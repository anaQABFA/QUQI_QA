'use strict';
/* Avisos de la bitácora diaria:
     · 5:00 pm (hora Colombia) de un día hábil: correo al analista que todavía no completó la bitácora de HOY.
     · Mañana siguiente (desde las 8:00 am): segundo correo a quien sigue sin completar una bitácora de un día ya cerrado.
       Mientras tenga días cerrados pendientes, la aplicación le bloquea todo menos la bitácora (el bloqueo lo aplica el navegador).
   Un día no se exige si el analista estaba ausente (vacaciones, permiso, incapacidad), si es fin de semana o festivo,
   o si el administrador lo excusó (colección bit_excusas).
   Variables (todas opcionales):
     BITACORA_AVISOS=off      → no envía correos
     BITACORA_BLOQUEO=off     → no bloquea la aplicación
     BITACORA_MIN_HORAS=6     → horas registradas para dar por completa la bitácora de un día
     BITACORA_HORA=17         → hora del primer aviso (0-23, hora de Colombia)
     BITACORA_HORA2=8         → hora del segundo aviso (día siguiente)
     BITACORA_DESDE=AAAA-MM-DD → primer día que se exige (por omisión, el día en que se activa) */
const db = require('./db');
const store = require('./store');

/* ---- días hábiles de Colombia (misma lógica que el navegador) ---- */
const pad2 = n => String(n).padStart(2, '0');
function easterUTC(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(y, mo - 1, da);
}
const ymdUTC = ms => { const d = new Date(ms); return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()); };
const holCache = {};
function festivosCO(y) {
  if (holCache[y]) return holCache[y];
  const set = {}, DAY = 86400000, U = (m, d) => Date.UTC(y, m - 1, d);
  const nextMon = ms => { const w = new Date(ms).getUTCDay(); return ms + (w === 1 ? 0 : (8 - w) % 7) * DAY; };
  const put = ms => { set[ymdUTC(ms)] = 1; };
  [[1, 1], [5, 1], [7, 20], [8, 7], [12, 8], [12, 25]].forEach(x => put(U(x[0], x[1])));
  [[1, 6], [3, 19], [6, 29], [8, 15], [10, 12], [11, 1], [11, 11]].forEach(x => put(nextMon(U(x[0], x[1]))));
  const E = easterUTC(y);
  put(E - 3 * DAY); put(E - 2 * DAY); put(nextMon(E + 39 * DAY)); put(nextMon(E + 60 * DAY)); put(nextMon(E + 68 * DAY));
  return (holCache[y] = set);
}
function esHabil(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); if (!m) return false;
  const w = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay();
  return w !== 0 && w !== 6 && !festivosCO(+m[1])[s];
}
/* Fecha, hora y día de la semana en Colombia (UTC-5, sin horario de verano). */
function enColombia(now) {
  const d = new Date((now ? now.getTime() : Date.now()) - 5 * 3600000);
  return { ymd: d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()), hora: d.getUTCHours(), min: d.getUTCMinutes() };
}
const addDias = (s, n) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return ymdUTC(Date.UTC(+m[1], +m[2] - 1, +m[3]) + n * 86400000); };
function diasHabiles(desde, hastaIncl) {
  const out = []; if (!desde || !hastaIncl || desde > hastaIncl) return out;
  for (let d = desde, n = 0; d <= hastaIncl && n < 400; d = addDias(d, 1), n++) if (esHabil(d)) out.push(d);
  return out;
}
const fechaLarga = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (!m) return s; const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][d.getUTCDay()] + ' ' + (+m[3]) + ' de ' + ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'][+m[2] - 1]; };

/* ---- configuración ---- */
const off = v => String(process.env[v] || '').trim().toLowerCase() === 'off';
const avisosOn = () => !off('BITACORA_AVISOS');
const bloqueoOn = () => !off('BITACORA_BLOQUEO');
const hh = (v, d) => { const n = parseInt(process.env[v], 10); return Number.isInteger(n) && n >= 0 && n <= 23 ? n : d; };
const minHoras = () => { const n = Number(String(process.env.BITACORA_MIN_HORAS || '').replace(',', '.')); return n > 0 && n <= 12 ? n : 6; };

/* Horas registradas en un día de la bitácora (11 am–12:30 pm pesa 1,5; «libre» no cuenta). */
function horasDe(day) {
  let h = 0; const s = day && day.slots; if (!s || typeof s !== 'object') return 0;
  Object.keys(s).forEach(k => { const x = s[k]; if (x && x.e && x.e !== 'libre') h += k === '11' ? 1.5 : 1; });
  return h;
}

/* Primer día que se exige: se fija la primera vez que se consulta y no cambia. */
let desdeCache = null;
async function getDesde() {
  const env = String(process.env.BITACORA_DESDE || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(env)) return env;
  if (desdeCache) return desdeCache;
  const r = await db.q("SELECT value FROM meta WHERE key='bit_aviso_inicio'");
  if (r.rows[0] && r.rows[0].value && r.rows[0].value.ymd) return (desdeCache = r.rows[0].value.ymd);
  const hoy = enColombia().ymd;
  await db.q("INSERT INTO meta(key,value) VALUES ('bit_aviso_inicio', $1) ON CONFLICT (key) DO NOTHING", [JSON.stringify({ ymd: hoy })]);
  const r2 = await db.q("SELECT value FROM meta WHERE key='bit_aviso_inicio'");
  return (desdeCache = (r2.rows[0] && r2.rows[0].value && r2.rows[0].value.ymd) || hoy);
}
async function config() { return { desde: await getDesde(), minHoras: minHoras(), bloqueo: bloqueoOn(), avisos: avisosOn() }; }

/* ---- estado de cada analista ---- */
async function cargar(desde) {
  const us = (await db.q("SELECT id, name, email FROM users WHERE role='analista' AND active ORDER BY name")).rows;
  const fichas = await store.listDocs('analistas');
  const docDe = new Map(); fichas.forEach(f => { if (f.data && f.data.userId != null) docDe.set(Number(f.data.userId), f.id); });
  const dias = (await db.q("SELECT id, data FROM docs WHERE col='bitacora' AND (data->>'fecha') >= $1", [desde])).rows;
  const horas = new Map();   // «fichaId_fecha» → horas
  dias.forEach(r => horas.set(r.id, horasDe(r.data)));
  const aus = (await store.listDocs('ausencias')).map(r => r.data).filter(a => a && a.userId != null && a.desde && a.hasta);
  const exc = new Set((await store.listDocs('bit_excusas')).map(r => r.id));
  return { us, docDe, horas, aus, exc };
}
function exento(E, u, f) { return E.exc.has(u.id + '_' + f) || E.aus.some(a => Number(a.userId) === u.id && a.desde <= f && f <= a.hasta); }
function completo(E, u, f, min) { const fid = E.docDe.get(u.id); return !!fid && (E.horas.get(fid + '_' + f) || 0) >= min; }
/* Días hábiles exigibles que el analista no ha completado, entre «desde» y «hasta» (ambos incluidos). */
function pendientes(E, u, desde, hasta, min) { return diasHabiles(desde, hasta).filter(f => !exento(E, u, f) && !completo(E, u, f, min)); }

/* ---- correos ---- */
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const appUrl = () => String(process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
function msgPrimero(u, f, h, min) {
  const url = appUrl(), nom = String(u.name || '').split(' ')[0] || '';
  const text = 'Hola ' + nom + ',\n\nTodavía no completaste tu bitácora de hoy (' + fechaLarga(f) + '): llevas ' + String(h).replace('.', ',') + ' h registradas y se esperan al menos ' + String(min).replace('.', ',') + ' h.\n\n' +
    'Ingresa a QUQI_QA → Bitácora diaria y complétala. Si mañana al ingresar sigue pendiente, la aplicación quedará bloqueada hasta que la termines.\n' + (url ? '\n' + url + '\n' : '') + '\nCordialmente,\nEquipo de QA';
  const html = 'Hola ' + esc(nom) + ',<br><br>Todavía no completaste tu <b>bitácora de hoy</b> (' + esc(fechaLarga(f)) + '): llevas <b>' + esc(String(h).replace('.', ',')) + ' h</b> registradas y se esperan al menos <b>' + esc(String(min).replace('.', ',')) + ' h</b>.<br><br>' +
    'Ingresa a QUQI_QA → <b>Bitácora diaria</b> y complétala. Si mañana al ingresar sigue pendiente, la aplicación quedará <b>bloqueada</b> hasta que la termines.' + (url ? '<br><br><a href="' + esc(url) + '">Abrir QUQI_QA</a>' : '') + '<br><br>Cordialmente,<br><b>Equipo de QA</b>';
  return { subject: 'QUQI_QA · Completa tu bitácora de hoy', text, html };
}
function msgSegundo(u, dias) {
  const url = appUrl(), nom = String(u.name || '').split(' ')[0] || '', L = dias.map(fechaLarga);
  const text = 'Hola ' + nom + ',\n\nTienes pendiente la bitácora de:\n' + L.map(x => ' - ' + x).join('\n') + '\n\nMientras no la completes, QUQI_QA te mostrará solo la bitácora (el resto de la aplicación queda bloqueado).\n' + (url ? '\n' + url + '\n' : '') +
    '\nSi estabas ausente o hubo un inconveniente, avísale a la coordinación de QA para que excuse el día.\n\nCordialmente,\nEquipo de QA';
  const html = 'Hola ' + esc(nom) + ',<br><br>Tienes pendiente la <b>bitácora</b> de:<ul>' + L.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>Mientras no la completes, QUQI_QA te mostrará solo la bitácora (el resto de la aplicación queda <b>bloqueado</b>).' +
    (url ? '<br><br><a href="' + esc(url) + '">Abrir QUQI_QA</a>' : '') + '<br><br>Si estabas ausente o hubo un inconveniente, avísale a la coordinación de QA para que excuse el día.<br><br>Cordialmente,<br><b>Equipo de QA</b>';
  return { subject: 'QUQI_QA · Bitácora pendiente: la aplicación se bloqueó hasta que la completes', text, html };
}
const MAIL_OK = /^[^@\s]+@bancofinandina\.com$/i;

/* Registro de lo ya enviado (para no repetir tras un reinicio): una sola fila en meta. */
async function leerLog() { const r = await db.q("SELECT value FROM meta WHERE key='bit_avisos'"); return (r.rows[0] && r.rows[0].value) || {}; }
async function guardarLog(log, hoy) {
  const corte = addDias(hoy, -12);
  Object.keys(log).forEach(k => { if (String(log[k]).slice(0, 10) < corte) delete log[k]; });
  await db.q("INSERT INTO meta(key,value) VALUES ('bit_avisos', $1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()", [JSON.stringify(log)]);
}

let running = false, ultimo = null;
const hecho = new Set();   // fases ya resueltas hoy (en memoria; el registro en meta evita repetidos tras reiniciar)
/* Una revisión. «ahora» y «enviar» se pueden inyectar en las pruebas. Devuelve lo que hizo. */
async function tick(opts) {
  opts = opts || {};
  const ahora = opts.now || new Date(), t = enColombia(ahora), res = { fase: '', primeros: 0, segundos: 0, sinCorreo: [], errores: 0 };
  if (!avisosOn() || running) return res;
  if (!esHabil(t.ymd)) return res;
  const H1 = hh('BITACORA_HORA', 17), H2 = hh('BITACORA_HORA2', 8);
  const fase = t.hora >= H1 && t.hora < 22 ? 'primero' : (t.hora >= H2 && t.hora < Math.min(H1, 14) ? 'segundo' : '');
  if (!fase) return res;
  const clave = fase + ':' + t.ymd; if (!opts.force && hecho.has(clave)) return res;
  running = true; res.fase = fase;
  try {
    const enviar = opts.enviar || require('./ambientes').sendMail;
    if (!opts.enviar && !require('./ambientes').status().correo) return res;
    const desde = await getDesde(), min = minHoras();
    if (desde > t.ymd) { hecho.add(clave); return res; }
    const E = await cargar(desde), log = await leerLog();
    for (const u of E.us) {
      if (!MAIL_OK.test(String(u.email || '').trim())) { if (fase === 'primero' ? !exento(E, u, t.ymd) : true) res.sinCorreo.push(u.name); continue; }
      if (fase === 'primero') {
        if (exento(E, u, t.ymd) || completo(E, u, t.ymd, min)) continue;
        const k = 'p:' + u.id + ':' + t.ymd; if (log[k]) continue;
        const fid = E.docDe.get(u.id), h = fid ? (E.horas.get(fid + '_' + t.ymd) || 0) : 0, m = msgPrimero(u, t.ymd, h, min);
        log[k] = ahora.toISOString(); await guardarLog(log, t.ymd);   // se marca antes de enviar: si el servidor se reinicia no se duplica
        try { await enviar({ to: u.email.trim(), subject: m.subject, text: m.text, html: m.html }); res.primeros++; }
        catch (e) { res.errores++; delete log[k]; await guardarLog(log, t.ymd).catch(() => {}); console.error('Aviso de bitácora (' + u.name + '): ' + (e && e.message)); }
      } else {
        const dias = pendientes(E, u, desde, addDias(t.ymd, -1), min); if (!dias.length) continue;
        const k = 's:' + u.id + ':' + t.ymd; if (log[k]) continue;
        const m = msgSegundo(u, dias);
        log[k] = ahora.toISOString(); await guardarLog(log, t.ymd);
        try { await enviar({ to: u.email.trim(), subject: m.subject, text: m.text, html: m.html }); res.segundos++; }
        catch (e) { res.errores++; delete log[k]; await guardarLog(log, t.ymd).catch(() => {}); console.error('Aviso de bitácora (' + u.name + '): ' + (e && e.message)); }
      }
    }
    if (!res.errores) hecho.add(clave);
    ultimo = { en: ahora.toISOString(), fase, primeros: res.primeros, segundos: res.segundos, errores: res.errores };
    return res;
  } finally { running = false; }
}

/* Revisión periódica + «disparo suave» desde la cola de correo (el Apps Script consulta cada minuto y mantiene despierto el servidor). */
let ultimoDisparo = 0;
function disparar() {
  const ahora = Date.now(); if (ahora - ultimoDisparo < 5 * 60000) return;
  ultimoDisparo = ahora;
  const t = enColombia(); if (!avisosOn() || !esHabil(t.ymd)) return;   // fuera de ventana tick no consulta la base
  tick().catch(e => console.error('Avisos de bitácora: ' + (e && e.message)));
}
let timer = null;
function startScheduler() {
  if (timer || !avisosOn()) return;
  timer = setInterval(disparar, 10 * 60000); timer.unref();
}
const info = () => ({ avisos: avisosOn(), bloqueo: bloqueoOn(), minHoras: minHoras(), ultimo });

module.exports = { esHabil, festivosCO, diasHabiles, addDias, enColombia, horasDe, config, cargar, pendientes, exento, completo, tick, disparar, startScheduler, info, fechaLarga, msgPrimero, msgSegundo };
