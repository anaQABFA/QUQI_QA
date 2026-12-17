'use strict';
/* Ambientes QA en el servidor: cambia el estado de una fila (SI / NO / OCASIONALMENTE / MUY INTERMITENTE), registra el histórico,
   crea o cierra el Issue en Azure DevOps y envía el correo, igual que hacía el Apps Script de Google Sheets.
   También envía solos los recordatorios de los incidentes que siguen abiertos.

   Variables de entorno (todas secretas; nunca van en el código):
     AMB_MAIL_SECRET (+ AMB_MAIL_URL)  → correo: con AMB_MAIL_URL = «push» a un Apps Script publicado (apps_script_correo.gs); sin AMB_MAIL_URL = «cola» que recoge el script apps_script_correo_cola.gs
     AZURE_DEVOPS_PAT_WRITE          → llave de Azure con Work Items → Read & Write (si falta, se usa AZURE_DEVOPS_PAT)
     AZURE_DEVOPS_ORG                → organización (si falta, la de la configuración de Ambientes)
     AMB_REMINDERS=off               → apaga los recordatorios automáticos;  AMB_REMINDER_MINUTES (30 por defecto) → cada cuánto se revisan */
const store = require('./store');
const db = require('./db');
const L = require('./amb_logic');
const horario = require('./horario');
const perm = require('./perm');
const metrics = require('./metrics');
const { dayCO } = require('./azure');

/* Acepta la URL /exec completa o, por comodidad, solo el «ID de implementación» (AKfycb…) que muestra Apps Script. */
function normMailUrl(v) {
  const u = String(v || '').trim().replace(/^["']|["']$/g, '');
  if (/^AKfy[A-Za-z0-9_-]{20,}$/.test(u)) return 'https://script.google.com/macros/s/' + u + '/exec';
  return u;
}
const mailUrl = () => normMailUrl(process.env.AMB_MAIL_URL);
const mailSecret = () => String(process.env.AMB_MAIL_SECRET || '').trim();
const azPat = () => String(process.env.AZURE_DEVOPS_PAT_WRITE || process.env.AZURE_DEVOPS_PAT || '').trim();
const azBase = () => String(process.env.AZURE_DEVOPS_BASE_URL || 'https://dev.azure.com').replace(/\/+$/, '');
/* Dos formas de enviar: «push» (el servidor llama a un Apps Script publicado como web) o «cola» (el servidor deja los correos en una cola y un Apps Script de tu cuenta
   los recoge cada minuto con un activador: sirve cuando Google Workspace no permite publicar el script para «Cualquier persona»). */
const mailMode = () => !mailSecret() ? '' : mailUrl() ? 'push' : 'cola';
const mailOn = () => mailMode() !== '';
const azureOn = () => !!azPat();
const remindersOn = () => mailOn() && String(process.env.AMB_REMINDERS || '').toLowerCase() !== 'off';
const status = () => ({ correo: mailOn(), modoCorreo: mailMode(), azure: azureOn(), recordatorios: remindersOn() });

const isoNow = () => new Date().toISOString();
const errMsg = e => String((e && (e.msg || e.message)) || e || 'Error desconocido').slice(0, 300);

/* Un cambio a la vez por fila (y un recordatorio a la vez por incidente). */
const locks = new Map();
async function withLock(key, fn) {
  const prev = locks.get(key) || Promise.resolve();
  let release; const mine = new Promise(r => { release = r; });
  const chain = prev.then(() => mine); locks.set(key, chain);
  await prev.catch(() => {});
  try { return await fn(); }
  finally { release(); if (locks.get(key) === chain) locks.delete(key); }
}

/* Cada tipo de ambiente (qa | dev) tiene su propia configuración: documentos «amb» y «amb_dev». */
async function getCfg(env) { const r = await store.getDoc('config', L.ambCfgId(env)); return L.mergeAmb(r && r.data, env); }
const envLabel = env => L.AMB_ENV_LABEL[env === 'dev' ? 'dev' : 'qa'];
function cleanDesc(v) { return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').replace(/\r\n?/g, '\n').trim().slice(0, 2000); }

async function timed(url, opts) {
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 30000);
  try { return await fetch(url, Object.assign({ signal: ctl.signal }, opts)); }
  catch (e) { throw new Error(e.name === 'AbortError' ? 'El servicio tardó demasiado en responder.' : 'No se pudo conectar con el servicio.'); }
  finally { clearTimeout(to); }
}

/* ---------- correo (Apps Script) ---------- */
/* Traduce lo que respondió el servicio de correo a una causa que se pueda corregir. */
function mailProblem(status, text, j) {
  const t = String(text || '');
  if (j && j.ok === false && j.error) {
    const e = String(j.error);
    if (/secreto/i.test(e)) return 'el servicio rechazó la clave: AMB_MAIL_SECRET en Render debe ser idéntica a la propiedad AMB_MAIL_SECRET del Apps Script.';
    if (/destinatario no permitido/i.test(e)) return 'el servicio rechazó algún destinatario (solo acepta @bancofinandina.com). Revisa los correos en Ambientes → Configuración.';
    if (/authorization|permission|permiso|autoriz/i.test(e)) return 'Google no autorizó el envío: abre el script, ejecuta la función «autorizar» y acepta el permiso; luego crea una nueva versión de la implementación. Detalle: ' + e.slice(0, 160);
    if (/quota|cuota|limit/i.test(e)) return 'se agotó la cuota diaria de correos de Google. Detalle: ' + e.slice(0, 160);
    return e.slice(0, 220);
  }
  if (/accounts\.google\.com|ServiceLogin|Sign in|Iniciar sesi/i.test(t)) return 'Google pidió iniciar sesión: la implementación no es pública. Si tu Workspace no ofrece «Cualquier persona», deja AMB_MAIL_URL vacía en Render para usar el modo cola (el script recoge los correos con un activador).';
  if (status === 404 || /No se encontr|not found|Error 404/i.test(t)) return 'la URL del script no existe (404): revisa AMB_MAIL_URL; debe ser la «URL de la aplicación web» que termina en /exec.';
  if (status === 401 || status === 403) return 'Google negó el acceso (' + status + '): la implementación debe tener acceso «Cualquier persona» y la URL debe terminar en /exec.';
  if (/<html|<!doctype/i.test(t)) return 'el script respondió una página de error en vez de JSON' + (/TypeError|ReferenceError|SyntaxError/.test(t) ? ' (error de código dentro del script: ábrelo y revisa «Ejecuciones»)' : ' (revisa que la URL sea la /exec de la implementación más reciente)') + '.';
  return 'respuesta inesperada del servicio de correo (' + status + ').';
}
/* ---------- cola de correo (la recoge el Apps Script de tu cuenta) ---------- */
/* Para no mantener despierta la base de Neon: el Apps Script pregunta cada minuto, así que el servidor recuerda EN MEMORIA si hay
   correos pendientes y, cuando no los hay, responde vacío sin consultar la base. */
let colaHay = null;        // null = no se sabe (se revisa la base una vez) · true = puede haber · false = vacía
let colaGen = 0;           // sube con cada correo encolado: evita marcar «vacía» una cola que se llenó durante la consulta
let colaSondeoMs = 0;      // último contacto del script (en memoria)
let colaLimpiezaMs = 0;    // última limpieza de correos viejos
async function enqueueMail(m) {
  await store.setDoc('amb_outbox', store.newId(), { to: m.to, subject: m.subject, body: m.text, htmlBody: m.html, creadoEn: isoNow() }, 'sistema');
  colaGen++; colaHay = true;
}
async function colaPendientes() {
  colaSondeoMs = Date.now();
  if (colaHay === false) return [];                     // cola vacía: ni una consulta a la base
  const gen = colaGen;
  if (Date.now() - colaLimpiezaMs > 86400000) {
    colaLimpiezaMs = Date.now();
    await db.q("DELETE FROM docs WHERE col='amb_outbox' AND (data->>'creadoEn') < $1", [new Date(Date.now() - 7 * 86400000).toISOString()]);   /* lo que lleva 7 días sin recogerse ya no sirve */
  }
  await db.q("INSERT INTO meta(key,value) VALUES ('amb_cola_poll', $1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()", [JSON.stringify({ iso: isoNow() })]);
  const r = await db.q("SELECT id, data FROM docs WHERE col='amb_outbox' ORDER BY (data->>'creadoEn') LIMIT 10");
  if (!r.rows.length && gen === colaGen) colaHay = false; else colaHay = true;
  return r.rows.map(x => ({ id: x.id, to: x.data.to, subject: x.data.subject, body: x.data.body, htmlBody: x.data.htmlBody }));
}
async function colaConfirmar(ids) {
  const list = (Array.isArray(ids) ? ids : []).map(String).filter(i => store.ID_RE.test(i)).slice(0, 50);
  if (!list.length) return { confirmados: 0 };
  const r = await db.q("DELETE FROM docs WHERE col='amb_outbox' AND id = ANY($1::text[])", [list]);
  colaHay = null;                                       // puede quedar más por recoger: la próxima vez se revisa la base una vez
  return { confirmados: r.rowCount };
}
async function colaInfo() {
  const a = await db.q("SELECT count(*)::int AS n, min(data->>'creadoEn') AS viejo FROM docs WHERE col='amb_outbox'");
  const now = Date.now(), min = iso => iso ? Math.floor((now - Date.parse(iso)) / 60000) : null;
  let ultimo = colaSondeoMs ? Math.floor((now - colaSondeoMs) / 60000) : null;
  if (ultimo == null) { const p = await db.q("SELECT value FROM meta WHERE key='amb_cola_poll'"); ultimo = p.rows[0] && p.rows[0].value ? min(p.rows[0].value.iso) : null; }
  return { pendientes: a.rows[0].n, masAntiguoMin: min(a.rows[0].viejo), ultimoContactoMin: ultimo };
}
async function sendMail(m) {
  if (!mailOn()) throw new Error('El envío de correo no está configurado en el servidor.');
  if (mailMode() === 'cola') { await enqueueMail(m); return { cola: true }; }
  if (!/^https?:\/\/[^\s]+$/i.test(mailUrl())) throw new Error('Correo: AMB_MAIL_URL no es una dirección web válida. Debe ser la «URL de la aplicación web» completa (https://script.google.com/…/exec), no solo el ID.');
  let r;
  try {
    r = await timed(mailUrl(), { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: mailSecret(), to: m.to, subject: m.subject, body: m.text, htmlBody: m.html }) });
  } catch (e) { throw new Error('Correo: ' + e.message + (/\/exec\/?$/.test(mailUrl()) ? '' : ' Además, AMB_MAIL_URL no termina en /exec.')); }
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) {}
  if (!r.ok || !j || j.ok !== true) {
    const why = mailProblem(r.status, t, j); console.error('Correo de Ambientes: ' + why + ' [HTTP ' + r.status + ']');
    throw new Error('Correo: ' + why);
  }
}
async function probarCorreo(to) {
  const dest = String(to || '').trim();
  if (!/^[^@\s,;]+@bancofinandina\.com$/i.test(dest)) throw { status: 400, msg: 'Escribe un correo @bancofinandina.com para la prueba.' };
  let r;
  try { r = await sendMail({ to: dest, subject: 'Prueba de correo · QUQI_QA Ambientes', text: 'Si lees esto, el envío de correos de Ambientes funciona.', html: '<b>Si lees esto, el envío de correos de Ambientes funciona.</b>' }); }
  catch (e) { throw { status: 502, msg: errMsg(e) }; }
  return { ok: true, cola: !!(r && r.cola) };
}

/* ---------- Azure DevOps (escritura) ---------- */
async function azRequest(cfg, method, path, patchDoc) {
  const org = cfg.azure.org || String(process.env.AZURE_DEVOPS_ORG || '').trim(), proj = cfg.azure.proyecto;
  if (!org || !proj) throw new Error('Azure: falta la organización o el proyecto en la configuración de Ambientes.');
  let r;
  try {
    r = await timed(azBase() + '/' + encodeURIComponent(org) + '/' + encodeURIComponent(proj) + path, { method, redirect: 'manual',
      headers: { Authorization: 'Basic ' + Buffer.from(':' + azPat()).toString('base64'), 'Content-Type': 'application/json-patch+json', Accept: 'application/json' }, body: JSON.stringify(patchDoc) });
  } catch (e) { throw new Error('Azure: ' + e.message); }
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) {}
  if (r.status === 203 || r.status === 401 || (r.status >= 300 && r.status < 400)) throw new Error('Azure rechazó la llave (PAT): no es válida o venció.');
  if (r.status === 403) throw new Error('Azure: la llave (PAT) no tiene permiso para crear o editar work items (Work Items → Read & Write).');
  if (r.status === 404) throw new Error('Azure: no se encontró la organización o el proyecto.');
  return { status: r.status, ok: r.ok, json: j, text: t };
}
async function azCreateIssue(d, cfg) {
  const x = L.ambIssueDraft(d, cfg);
  const doc = [
    { op: 'add', path: '/fields/System.Title', value: x.titulo },
    { op: 'add', path: '/fields/System.Description', value: L.ambHtml(x.descripcion) },
    { op: 'add', path: '/fields/System.AreaPath', value: x.area },
    { op: 'add', path: '/fields/System.IterationPath', value: x.iteracion },
    { op: 'add', path: '/fields/System.Tags', value: x.etiquetas },
    { op: 'add', path: '/fields/Custom.Flujofuncional', value: x.flujo }
  ];
  const path = '/_apis/wit/workitems/$' + encodeURIComponent(x.tipo) + '?api-version=7.1';
  let r = await azRequest(cfg, 'POST', path, x.asignado ? doc.concat([{ op: 'add', path: '/fields/System.AssignedTo', value: x.asignado }]) : doc);
  if (!r.ok && x.asignado && r.status === 400 && /assigned|identity|user/i.test(r.text || '')) r = await azRequest(cfg, 'POST', path, doc);   /* el responsable no existe en Azure: se crea sin asignar */
  if (!r.ok || !r.json || !r.json.id) throw new Error('Azure no creó el Issue' + (r.json && r.json.message ? ': ' + String(r.json.message).slice(0, 220) : ' (' + r.status + ').'));
  return String(r.json.id);
}
async function azCloseIssue(id, cfg) {
  const r = await azRequest(cfg, 'PATCH', '/_apis/wit/workitems/' + encodeURIComponent(id) + '?api-version=7.1', [{ op: 'add', path: '/fields/System.State', value: cfg.azure.estadoCierre || 'Cerrado' }]);
  if (!r.ok) throw new Error('Azure no cerró el Issue #' + id + (r.json && r.json.message ? ': ' + String(r.json.message).slice(0, 220) : ' (' + r.status + ').'));
}

/* ---------- escritura de documentos (con difusión a las pantallas abiertas) ---------- */
async function put(col, id, patch, broadcast) {
  const d = await store.mergeDoc(col, id, patch, 'sistema'); broadcast({ op: 'set', col, id, data: d.data, version: d.version }); return d.data;
}
async function add(col, data, broadcast) {
  const id = store.newId(), d = await store.setDoc(col, id, data, 'sistema'); broadcast({ op: 'set', col, id, data: d.data, version: d.version }); return id;
}
async function histOf(hojaId) {
  const r = await db.q("SELECT id, data FROM docs WHERE col='amb_hist' AND data->>'hojaId'=$1", [hojaId]);
  return r.rows.map(x => Object.assign({ id: x.id }, x.data));
}

/* ---------- procesos con efectos externos (se pueden repetir sin duplicar) ---------- */
async function procesarApertura(recId, broadcast) {
  let rec = (await store.getDoc('amb_hist', recId)).data; const env = rec.amb === 'dev' ? 'dev' : 'qa', cfg = await getCfg(env);
  const out = { issue: rec.issue || '', issueEstado: '', correoEstado: '', errores: [] };
  const base = { hoja: rec.hoja, detalle: rec.detalle, desc: rec.desc, descError: rec.descError || '', amb: env };
  if (!rec.issue) {
    if (!azureOn()) { out.issueEstado = 'sin_config'; await put('amb_hist', recId, { issueEstado: 'sin_config', issueError: '' }, broadcast); }
    else {
      try { const id = await azCreateIssue(base, cfg); out.issue = id; out.issueEstado = 'ok'; rec = await put('amb_hist', recId, { issue: id, issueUrl: L.ambIssueUrl(cfg, id, azBase()), issueEstado: 'ok', issueError: '' }, broadcast); await sincIssue(recId, id, rec.issueUrl, broadcast).catch(() => {}); }
      catch (e) { console.error('Issue de Ambientes: ' + errMsg(e)); out.issueEstado = 'error'; out.errores.push(errMsg(e)); await put('amb_hist', recId, { issueEstado: 'error', issueError: errMsg(e) }, broadcast); }
    }
  } else out.issueEstado = 'ok';
  if (!rec.enviado) {
    if (!mailOn()) { out.correoEstado = 'sin_config'; await put('amb_hist', recId, { correoEstado: 'sin_config', correoError: '' }, broadcast); }
    else {
      try { await sendMail(L.ambMensaje('inc', Object.assign({}, base, { issue: out.issue, issueUrl: (rec && rec.issueUrl) || '' }), cfg)); out.correoEstado = 'ok'; out.cola = mailMode() === 'cola'; await put('amb_hist', recId, { enviado: true, enviadoEn: isoNow(), correoEstado: 'ok', correoError: '', viaCola: mailMode() === 'cola' }, broadcast); }
      catch (e) { out.correoEstado = 'error'; out.errores.push(errMsg(e)); await put('amb_hist', recId, { correoEstado: 'error', correoError: errMsg(e) }, broadcast); }
    }
  } else out.correoEstado = 'ok';
  return out;
}
async function procesarCierre(recId, broadcast) {
  let rec = (await store.getDoc('amb_hist', recId)).data; const env = rec.amb === 'dev' ? 'dev' : 'qa', cfg = await getCfg(env);
  const out = { issue: rec.issue || '', issueEstado: '', correoEstado: '', errores: [] };
  const base = { hoja: rec.hoja, detalle: rec.detalle, desc: rec.desc, descError: rec.descError || '', issue: rec.issue || '', issueUrl: rec.issueUrl || '', amb: env };
  if (!rec.issue) out.issueEstado = 'sin_issue';
  else if (rec.issueCerrado) out.issueEstado = 'ok';
  else if (!azureOn()) { out.issueEstado = 'sin_config'; }
  else {
    try { await azCloseIssue(rec.issue, cfg); out.issueEstado = 'ok'; rec = await put('amb_hist', recId, { issueCerrado: true, issueEstado: 'ok', issueError: '' }, broadcast); }
    catch (e) { console.error('Issue de Ambientes: ' + errMsg(e)); out.issueEstado = 'error'; out.errores.push(errMsg(e)); await put('amb_hist', recId, { issueEstado: 'error', issueError: errMsg(e) }, broadcast); }
  }
  if (!rec.enviado) {
    if (!mailOn()) { out.correoEstado = 'sin_config'; await put('amb_hist', recId, { correoEstado: 'sin_config', correoError: '' }, broadcast); }
    else {
      try { await sendMail(L.ambMensaje('cierre', base, cfg)); out.correoEstado = 'ok'; out.cola = mailMode() === 'cola'; await put('amb_hist', recId, { enviado: true, enviadoEn: isoNow(), correoEstado: 'ok', correoError: '', viaCola: mailMode() === 'cola' }, broadcast); }
      catch (e) { out.correoEstado = 'error'; out.errores.push(errMsg(e)); await put('amb_hist', recId, { correoEstado: 'error', correoError: errMsg(e) }, broadcast); }
    }
  } else out.correoEstado = 'ok';
  return out;
}

/* ---------- cambio de estado ---------- */
async function setEstado(user, b, broadcast) {
  const hojaId = String((b && b.hojaId) || ''), rk = String((b && b.rk) || '');
  const canon = L.AMB_VALIDOS.find(v => v === String((b && b.valor) || '').trim().toUpperCase());
  if (!canon) throw { status: 400, msg: 'Estado no válido. Usa SI, NO, OCASIONALMENTE o MUY INTERMITENTE.' };
  if (!store.ID_RE.test(hojaId) || !/^r\d{1,5}$/.test(rk)) throw { status: 400, msg: 'Fila inválida.' };
  return withLock(hojaId + '|' + rk, async () => {
    const hr = await store.getDoc('amb_hojas', hojaId), row = hr && hr.data && hr.data.tipo !== 'catalogo' && hr.data.rows && hr.data.rows[rk];
    if (!row) throw { status: 404, msg: 'No existe esa fila de Ambientes.' };
    const env = L.ambEnvOf(hr.data);
    if (!perm.canSeeEnv(user.role, env)) throw { status: 403, msg: env === 'dev' ? 'Los ambientes DEV no están disponibles para tu perfil.' : 'Tu perfil (Ambientes DEV) solo gestiona los ambientes de DEV.' };
    const old = row.est, wasSI = L.ambIsSI(old), t = L.ambTransicion(old, canon);
    if (!t.cambia || (wasSI && t.valorH === 'SI')) return { ok: true, accion: 'sin_cambio' };
    /* Al reportar una falla hay que describir el error: esa descripción es la que viaja al Issue de Azure DevOps. */
    const descError = cleanDesc(b && b.descripcion);
    if (t.abre && !wasSI && descError.length < 5) throw { status: 400, msg: 'Describe el error (cómo se presenta, qué ves o qué mensaje sale): esa descripción es la que se escribe en el Issue de Azure DevOps.' };
    const abreYa = t.abre && !wasSI;
    const afect = abreYa ? await validarAfectados(user, env, b && b.proyectos) : [];   /* se valida antes de escribir nada */
    const now = isoNow(), abre = t.abre && !wasSI, cierra = t.cierra && wasSI;
    const patch = { est: canon }; if (t.actualizaFecha) { patch.ult = now; patch.hist = t.valorH; } if (abre) patch.aviso = now;
    await put('amb_hojas', hojaId, { rows: { [rk]: patch } }, broadcast);
    const base = { hoja: hr.data.name, hojaId, rowKey: rk, detalle: row.det, desc: row.desc, autor: user.name, amb: env };
    if (abre) {
      const id = await add('amb_hist', Object.assign({}, base, { falla: 'SI', fecha: now, issue: '', enviado: false, solventado: '', descError, afectados: [] }), broadcast);
      let nAfect = 0; try { nAfect = (await aplicarAfectados(user, id, afect, broadcast)).length; } catch (e) { console.error('Proyectos afectados de la falla: ' + errMsg(e)); }
      const r = await procesarApertura(id, broadcast);
      return Object.assign({ ok: true, accion: 'abre', recId: id, afectados: nAfect }, r);
    }
    if (cierra) {
      const open = (await histOf(hojaId)).filter(r => L.ambIsSI(r.falla) && !r.cierreEn && (r.rowKey ? r.rowKey === rk : r.detalle === row.det)).sort((a, c) => String(c.fecha).localeCompare(String(a.fecha)))[0] || null;
      const id = await add('amb_hist', Object.assign({}, base, { falla: 'NO (Solucionado)', fecha: now, issue: (open && open.issue) || '', issueUrl: (open && open.issueUrl) || '', descError: (open && open.descError) || '', solventado: 'SI', enviado: false, abre: open ? open.id : '' }), broadcast);
      let descongelados = 0;
      if (open) { await put('amb_hist', open.id, { cierreEn: now, cerradoPor: user.name }, broadcast); try { descongelados = await cerrarAfectados(open.id, now, broadcast); } catch (e) { console.error('Descongelar proyectos de la falla: ' + errMsg(e)); } }
      const r = await procesarCierre(id, broadcast);
      return Object.assign({ ok: true, accion: 'cierra', recId: id, descongelados }, r);
    }
    return { ok: true, accion: 'estado' };
  });
}
/* Repite lo que falló (crear el Issue, cerrarlo o enviar el correo) sin duplicar lo que ya salió bien. */
async function reintentar(user, recId, broadcast) {
  if (!store.ID_RE.test(String(recId || ''))) throw { status: 400, msg: 'Registro inválido.' };
  const r = await store.getDoc('amb_hist', recId); if (!r) throw { status: 404, msg: 'No existe ese registro.' };
  if (!perm.canSeeEnv(user.role, L.ambEnvOf(r.data))) throw { status: 403, msg: 'Ese registro no está disponible para tu perfil.' };
  return withLock('rec|' + recId, async () => {
    const out = L.ambIsSI(r.data.falla) ? await procesarApertura(recId, broadcast) : await procesarCierre(recId, broadcast);
    return Object.assign({ ok: true, accion: 'reintento', recId }, out);
  });
}

/* ---------- proyectos afectados por una falla: congelado total o parcial ----------
   Al reportar una falla se eligen los proyectos que bloquea. Cada proyecto de QUQI recibe una entrada «amb_falla» en su seguimiento:
     total   → los días hábiles no cuentan para el plazo de QA y no se exige la meta diaria (igual que el congelado por prioridad)
     parcial → los días siguen contando, pero no se exige la meta diaria
   Al solucionarse la falla, la entrada se cierra sola (finFecha) y el proyecto se descongela. Un proyecto con varias fallas abiertas
   sigue congelado hasta que se resuelvan todas. Los proyectos que no están en QUQI se anotan por nombre («otro») solo en la falla. */
const SEG_FALLA = 'amb_falla';
const ALCANCES = ['total', 'parcial'];
const nameClean = v => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
const nameKey = v => 'otro:' + nameClean(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const AFECT_ROLES = ['admin', 'analista', 'ambientes', 'ambientes_dev'];   /* el PO reporta fallas, pero no elige proyectos */

/* Lista mínima de proyectos que se pueden marcar (el perfil Ambientes no ve proyectos, solo esta lista). */
async function proyectosAbiertos(user) {
  if (!AFECT_ROLES.includes(user.role)) return [];
  const rows = await store.listDocs('projects');
  return rows.filter(r => r.data && !metrics.isClosed(r.data) && !metrics.isDesest(r.data) && metrics.isReceived(r.data) && (user.role !== 'analista' || perm.projAssigned('analista', user.id, r.id)))
    .map(r => ({ id: r.id, name: String(r.data.name || r.id), analista: (r.data.asignacion && r.data.asignacion.analista && r.data.asignacion.analista.name) || '' }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
/* Valida y normaliza lo que llega del navegador: [{id | nombre, alcance}]. No escribe nada. */
async function validarAfectados(user, env, lista) {
  const arr = Array.isArray(lista) ? lista.slice(0, 40) : [];
  if (arr.length && !AFECT_ROLES.includes(user.role)) throw { status: 403, msg: 'Tu perfil no elige proyectos afectados.' };
  const out = [], seen = new Set();
  for (const x of arr) {
    if (!x || typeof x !== 'object') continue;
    const alcance = ALCANCES.includes(String(x.alcance)) ? String(x.alcance) : '';
    if (!alcance) throw { status: 400, msg: 'Indica si cada proyecto queda en congelado total o parcial.' };
    const pid = String(x.id || x.projectId || '');
    if (pid) {
      if (!store.ID_RE.test(pid)) throw { status: 400, msg: 'Proyecto inválido.' };
      const pr = await store.getDoc('projects', pid);
      if (!pr) throw { status: 404, msg: 'Uno de los proyectos ya no existe.' };
      if (metrics.isClosed(pr.data)) throw { status: 400, msg: 'El proyecto «' + (pr.data.name || pid) + '» ya está cerrado.' };
      if (user.role === 'analista' && !perm.projAssigned('analista', user.id, pid)) throw { status: 403, msg: 'El proyecto «' + (pr.data.name || pid) + '» no está asignado a ti.' };
      if (seen.has(pid)) continue; seen.add(pid);
      out.push({ key: pid, projectId: pid, nombre: String(pr.data.name || pid), alcance });
    } else {
      const nombre = nameClean(x.nombre);
      if (nombre.length < 3) throw { status: 400, msg: 'Escribe el nombre del proyecto que no está en QUQI (mínimo 3 letras).' };
      const key = nameKey(nombre); if (seen.has(key)) continue; seen.add(key);
      out.push({ key, projectId: '', nombre, alcance });
    }
  }
  return out;
}
async function crearSegFalla(rec, it, user, broadcast) {
  const now = isoNow();
  const data = { projectId: it.projectId, tipo: SEG_FALLA, fecha: dayCO(now), ts: now, texto: rec.descError || '', alcance: it.alcance, recId: rec.id,
    ambiente: String(rec.hoja || '') + ' · ' + String(rec.detalle || ''), amb: L.ambEnvOf(rec), issue: rec.issue || '', issueUrl: rec.issueUrl || '', finFecha: '', finTs: '', origen: 'ambiente', autor: user.name };
  return add('seguimiento', data, broadcast);
}
/* Agrega proyectos a una falla (ya validados). Devuelve la lista completa de afectados de la falla. */
async function aplicarAfectados(user, recId, items, broadcast) {
  if (!items.length) return [];
  const rec = Object.assign({ id: recId }, (await store.getDoc('amb_hist', recId)).data);
  const lista = Array.isArray(rec.afectados) ? rec.afectados.slice() : [];
  for (const it of items) {
    if (lista.some(a => a.key === it.key)) continue;
    const segId = it.projectId ? await crearSegFalla(rec, it, user, broadcast) : '';
    lista.push({ key: it.key, projectId: it.projectId, nombre: it.nombre, alcance: it.alcance, segId, por: user.name, en: isoNow() });
  }
  await put('amb_hist', recId, { afectados: lista }, broadcast);
  return lista;
}
/* Al solucionarse la falla: se cierran las entradas de los proyectos (se descongelan). */
async function cerrarAfectados(recId, now, broadcast) {
  const r = await db.q("SELECT id FROM docs WHERE col='seguimiento' AND data->>'tipo'=$1 AND data->>'recId'=$2 AND COALESCE(data->>'finFecha','')=''", [SEG_FALLA, recId]);
  for (const x of r.rows) await put('seguimiento', x.id, { finFecha: dayCO(now), finTs: now }, broadcast);
  return r.rows.length;
}
/* Si cambia el número del Issue (se crea después de marcar la falla), las entradas del seguimiento lo copian. */
async function sincIssue(recId, issue, issueUrl, broadcast) {
  const r = await db.q("SELECT id FROM docs WHERE col='seguimiento' AND data->>'tipo'=$1 AND data->>'recId'=$2", [SEG_FALLA, recId]);
  for (const x of r.rows) await put('seguimiento', x.id, { issue: issue || '', issueUrl: issueUrl || '' }, broadcast);
}
/* Cambios posteriores sobre una falla abierta: agregar proyectos, cambiar total/parcial o quitar un proyecto. */
async function afectados(user, b, broadcast) {
  const recId = String((b && b.recId) || ''), accion = String((b && b.accion) || '');
  if (!store.ID_RE.test(recId)) throw { status: 400, msg: 'Registro inválido.' };
  if (!AFECT_ROLES.includes(user.role)) throw { status: 403, msg: 'Tu perfil no elige proyectos afectados.' };
  return withLock('rec|' + recId, async () => {
    const r = await store.getDoc('amb_hist', recId);
    if (!r || !L.ambIsSI(r.data.falla)) throw { status: 404, msg: 'No existe esa falla.' };
    const env = L.ambEnvOf(r.data);
    if (!perm.canSeeEnv(user.role, env)) throw { status: 403, msg: env === 'dev' ? 'Los ambientes DEV no están disponibles para tu perfil.' : 'Tu perfil (Ambientes DEV) solo gestiona los ambientes de DEV.' };
    if (r.data.cierreEn) throw { status: 400, msg: 'Esa falla ya está solucionada: ya no se pueden cambiar los proyectos afectados.' };
    if (accion === 'agregar') {
      const items = await validarAfectados(user, env, b && b.proyectos);
      if (!items.length) throw { status: 400, msg: 'Elige al menos un proyecto.' };
      const lista = await aplicarAfectados(user, recId, items, broadcast);
      return { ok: true, afectados: lista };
    }
    const key = String((b && b.key) || ''), lista = Array.isArray(r.data.afectados) ? r.data.afectados.slice() : [], i = lista.findIndex(a => a.key === key);
    if (i < 0) throw { status: 404, msg: 'Ese proyecto no está marcado en esta falla.' };
    const it = lista[i];
    if (user.role === 'analista' && it.projectId && !perm.projAssigned('analista', user.id, it.projectId)) throw { status: 403, msg: 'Ese proyecto no está asignado a ti.' };
    if (accion === 'alcance') {
      const alcance = ALCANCES.includes(String(b.alcance)) ? String(b.alcance) : '';
      if (!alcance) throw { status: 400, msg: 'Elige congelado total o parcial.' };
      lista[i] = Object.assign({}, it, { alcance });
      if (it.segId) await put('seguimiento', it.segId, { alcance }, broadcast).catch(() => {});
    } else if (accion === 'quitar') {
      if (it.segId) { await store.delDoc('seguimiento', it.segId); broadcast({ op: 'del', col: 'seguimiento', id: it.segId }); }
      lista.splice(i, 1);
    } else throw { status: 400, msg: 'Acción no válida.' };
    await put('amb_hist', recId, { afectados: lista }, broadcast);
    return { ok: true, afectados: lista };
  });
}

/* ---------- Ambientes DEV: se crean copiando la estructura de QA ---------- */
/* Copia cada hoja de QA como hoja DEV (id «dev-…», nombre «… DEV», todas las filas en NO y sin histórico) y la configuración de QA como
   configuración de DEV. Se puede repetir: lo que ya existe en DEV no se toca (sirve para traer las hojas nuevas de QA). */
async function duplicarDev(user, broadcast) {
  if (user.role !== 'admin') throw { status: 403, msg: 'Solo el administrador crea los ambientes DEV.' };
  const hojas = (await store.listDocs('amb_hojas')).filter(r => L.ambEnvOf(r.data) === 'qa');
  if (!hojas.length) throw { status: 400, msg: 'Todavía no hay ambientes de QA para copiar: carga primero el Excel de Ambientes QA.' };
  const out = { creadas: [], existentes: [], configCreada: false };
  for (const r of hojas.sort((a, b) => (a.data.orden || 0) - (b.data.orden || 0))) {
    const id = 'dev-' + r.id;
    if (await store.getDoc('amb_hojas', id)) { out.existentes.push(id); continue; }
    const d = JSON.parse(JSON.stringify(r.data));
    d.id = id; d.amb = 'dev'; d.name = String(d.name || r.id) + ' DEV';
    if (d.rows) Object.keys(d.rows).forEach(k => { Object.assign(d.rows[k], { est: 'NO', hist: '', ult: '', aviso: '' }); });
    const saved = await store.setDoc('amb_hojas', id, d, user.name);
    broadcast({ op: 'set', col: 'amb_hojas', id, data: saved.data, version: saved.version }); out.creadas.push(id);
  }
  if (!(await store.getDoc('config', 'amb_dev'))) {
    const qa = await getCfg('qa'), c = JSON.parse(JSON.stringify(qa));
    c.azure.etiqueta = 'Ambiente DEV';
    const saved = await store.setDoc('config', 'amb_dev', c, user.name);
    broadcast({ op: 'set', col: 'config', id: 'amb_dev', data: saved.data, version: saved.version }); out.configCreada = true;
  }
  return Object.assign({ ok: true }, out);
}

/* ---------- recordatorios automáticos ---------- */
async function recDesde() {
  const r = await db.q("SELECT value FROM meta WHERE key='amb_rec_desde'");
  if (r.rows[0] && r.rows[0].value && r.rows[0].value.iso) return r.rows[0].value.iso;
  const iso = isoNow();
  await db.q("INSERT INTO meta(key,value) VALUES ('amb_rec_desde', $1) ON CONFLICT (key) DO NOTHING", [JSON.stringify({ iso })]);
  return iso;
}
let running = false;
async function runReminders(broadcast) {
  if (!remindersOn() || running) return { enviados: 0, errores: 0 };
  running = true; let enviados = 0, errores = 0;
  try {
    const desde = await recDesde(), now = isoNow();
    const hojasAll = (await store.listDocs('amb_hojas')).filter(r => r.data && r.data.tipo !== 'catalogo' && r.data.rows).map(r => Object.assign({ id: r.id }, r.data));
    const histAll = (await store.listDocs('amb_hist')).map(r => Object.assign({ id: r.id }, r.data));
    /* QA y DEV se revisan por separado: cada uno con su configuración (horas, correos, enlaces). */
    for (const env of ['qa', 'dev']) {
    const cfg = await getCfg(env), hojas = hojasAll.filter(h => L.ambEnvOf(h) === env), hist = histAll.filter(h => L.ambEnvOf(h) === env);
    for (const inc of L.ambOpenIncidents(hojas, hist, now, cfg.horasRecordatorio)) {
      /* Los incidentes que ya estaban abiertos cuando se activó el envío automático cuentan desde ese momento (no se manda un aluvión de recordatorios atrasados). */
      const desdeAviso = L.ambHorasDesde(inc.aviso > desde ? inc.aviso : desde, now);
      if (desdeAviso < cfg.horasRecordatorio) continue;
      await withLock(inc.hojaId + '|' + inc.rk, async () => {
        const fresh = (await store.getDoc('amb_hojas', inc.hojaId)), row = fresh && fresh.data.rows && fresh.data.rows[inc.rk];
        if (!row || !L.ambIsSI(row.est)) return;
        const prev = row.aviso || '', aviso = (prev || inc.inicio) > desde ? (prev || inc.inicio) : desde;
        if (L.ambHorasDesde(aviso, isoNow()) < cfg.horasRecordatorio) return;
        await put('amb_hojas', inc.hojaId, { rows: { [inc.rk]: { aviso: isoNow() } } }, broadcast);   /* se marca antes de enviar: si el servidor se reinicia no se duplica */
        try {
          await sendMail(L.ambMensaje('rec', { hoja: inc.hoja, detalle: inc.detalle, issue: (inc.rec && inc.rec.issue) || '', issueUrl: (inc.rec && inc.rec.issueUrl) || '', desc: inc.desc, descError: (inc.rec && inc.rec.descError) || '', horas: inc.horas, amb: env }, cfg));
          if (inc.rec) await put('amb_hist', inc.rec.id, { nRec: (Number(inc.rec.nRec) || 0) + 1, ultimoRecordatorio: isoNow() }, broadcast);
          enviados++;
        } catch (e) {
          errores++; console.error('Recordatorio de Ambientes (' + inc.hoja + ' · ' + inc.detalle + '): ' + errMsg(e));
          await put('amb_hojas', inc.hojaId, { rows: { [inc.rk]: { aviso: prev } } }, broadcast).catch(() => {});   /* se reintenta en la próxima revisión */
        }
      });
    }
    }
  } catch (e) { console.error('Revisión de recordatorios de Ambientes: ' + errMsg(e)); errores++; }
  finally { running = false; }
  return { enviados, errores };
}
let timer = null;
function startScheduler(broadcast) {
  if (!remindersOn() || timer) return;
  const every = Math.max(1, Math.floor(Number(process.env.AMB_REMINDER_MINUTES) || 30)) * 60000;
  recDesde().catch(() => {});
  const tick = () => { if (horario.enHorario()) runReminders(broadcast); };   /* fuera de horario no se consulta la base: Neon se duerme */
  setTimeout(tick, 60000).unref();
  timer = setInterval(tick, every); timer.unref();
}

module.exports = { sendMail, proyectosAbiertos, afectados, cerrarAfectados, sincIssue, duplicarDev, envLabel, colaPendientes, colaConfirmar, colaInfo, normMailUrl, probarCorreo, status, setEstado, reintentar, runReminders, startScheduler, recDesde };
