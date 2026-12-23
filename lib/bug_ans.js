'use strict';
/* Aviso por correo cuando un bug de Azure DevOps supera su ANS.
   El ANS de cada bug depende de su PRIORIDAD (campo Priority de Azure; el analista puede cambiarla en QUQI_QA):
     0 → Crítica · 1 → Alta · 2 → Media · 3 (y 4) → Baja. Sin prioridad se usa la severidad.
   Destinatarios: el desarrollador del proyecto, el desarrollador asignado al bug en Azure, el PMO líder y el analista QA del proyecto
   (solo direcciones @bancofinandina.com). Un correo al vencer y un recordatorio cada BUG_ANS_HORAS_RECORDATORIO horas (24 por omisión)
   mientras siga abierto.
   Variables (opcionales):  BUG_ANS_AVISOS=off  → no envía · BUG_ANS_HORAS_RECORDATORIO=24 */
const db = require('./db');
const store = require('./store');
const horario = require('./horario');

const MAIL_OK = /^[^@\s]+@bancofinandina\.com$/i;
const DEFAULT_ANS = { horas: { critica: 4, alta: 8, media: 24, baja: 72 }, objetivoPct: 90, laboral: true, inicio: 7, fin: 18, evento: 'resolucion' };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function mergeAns(c) {
  const d = JSON.parse(JSON.stringify(DEFAULT_ANS)); if (!c || typeof c !== 'object') return d;
  const num = (v, def) => (v == null || v === '' || isNaN(Number(v)) || Number(v) < 0) ? def : Number(v);
  ['critica', 'alta', 'media', 'baja'].forEach(k => { d.horas[k] = num(c.horas && c.horas[k], d.horas[k]); });
  d.objetivoPct = clamp(num(c.objetivoPct, d.objetivoPct), 0, 100);
  d.laboral = c.laboral == null ? d.laboral : !!c.laboral;
  d.inicio = clamp(Math.round(num(c.inicio, d.inicio)), 0, 23); d.fin = clamp(Math.round(num(c.fin, d.fin)), 1, 24);
  if (d.fin <= d.inicio) { d.inicio = DEFAULT_ANS.inicio; d.fin = DEFAULT_ANS.fin; }
  d.evento = c.evento === 'activacion' ? 'activacion' : 'resolucion';
  return d;
}
const stripAcc = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function severityKey(s) {
  const t = stripAcc(s).toLowerCase().trim();
  if (/^1\b|crit|bloque|blocker|urgent/.test(t)) return 'critica';
  if (/^2\b|alta|high|mayor|major/.test(t)) return 'alta';
  if (/^4\b|baja|low|menor|minor|trivial/.test(t)) return 'baja';
  return 'media';
}
const TIER_OF_PRIO = ['critica', 'alta', 'media', 'baja'];
const PRIO_OF_TIER = { critica: 0, alta: 1, media: 2, baja: 3 };
const TIER_LABEL = { critica: 'Crítica', alta: 'Alta', media: 'Media', baja: 'Baja' };
/* Prioridad efectiva 0-3: la que el analista fijó en QUQI_QA (over), si no la de Azure, si no la que sale de la severidad. */
function bugPriority(b, over) {
  const o = over && over[b.id] != null ? parseInt(over[b.id], 10) : NaN;
  if (o >= 0 && o <= 3) return { n: o, origen: 'manual' };
  const n = parseInt(String((b && b.pr) || '').trim(), 10);
  if (n >= 0 && n <= 4 && String((b && b.pr) || '').trim() !== '') return { n: Math.min(n, 3), origen: 'azure' };
  return { n: PRIO_OF_TIER[severityKey((b && b.s) || '')], origen: 'auto' };
}
const tierOf = (b, over) => TIER_OF_PRIO[bugPriority(b, over).n];

/* Horas entre dos instantes; si laboral, solo lun–vie dentro de [inicio, fin) en hora de Colombia. */
function hoursBetween(a, b, cfg) {
  if (!(a instanceof Date) || !(b instanceof Date) || b <= a) return 0;
  if (!cfg || !cfg.laboral) return (b - a) / 36e5;
  const OFF = 5 * 3600000, A = a.getTime() - OFF, B = b.getTime() - OFF; let total = 0;
  const day0 = Math.floor(A / 86400000) * 86400000;
  for (let t = day0, i = 0; t <= B && i < 800; t += 86400000, i++) {
    const dow = new Date(t).getUTCDay(); if (dow === 0 || dow === 6) continue;
    const lo = Math.max(t + cfg.inicio * 3600000, A), hi = Math.min(t + cfg.fin * 3600000, B);
    if (hi > lo) total += (hi - lo) / 36e5;
  }
  return total;
}
const isClosedState = e => /closed|cerrad|resolv|resuel|done|hecho|complet|removed|eliminad/i.test(String(e || ''));
function evalBug(b, cfg, now, over) {
  const sev = tierOf(b, over), limite = cfg.horas[sev], start = b.c ? new Date(b.c) : null;
  const endIso = cfg.evento === 'activacion' ? (b.a || b.r || b.k) : (b.r || b.k), end = endIso ? new Date(endIso) : null;
  if (!start || isNaN(start)) return { sev, limite, estado: 'sin_fecha', horas: null };
  if (end && !isNaN(end)) { const h = hoursBetween(start, end, cfg); return { sev, limite, horas: h, estado: h <= limite ? 'cumple' : 'incumple' }; }
  if (isClosedState(b.e)) return { sev, limite, estado: 'sin_fecha', horas: null };
  const h = hoursBetween(start, now, cfg);
  return { sev, limite, horas: h, estado: h > limite ? 'vencido' : 'en_curso' };
}

/* ---- correo ---- */
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmtH = h => (Math.round(h * 10) / 10).toString().replace('.', ',') + ' h';
const appUrl = () => String(process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
function mensaje(it) {
  const b = it.b, e = it.ev, p = it.p, url = it.url, rec = it.n > 0;
  const subject = 'QUQI_QA · ANS vencido' + (rec ? ' (recordatorio)' : '') + ': bug #' + b.id + ' · ' + (p.name || '');
  const lin = [['Bug', '#' + b.id + (b.t ? ' · ' + b.t : '')], ['Proyecto', p.name || ''], ['Prioridad', 'P' + it.pr.n + ' · ' + TIER_LABEL[e.sev]], ['Tiempo máximo (ANS)', fmtH(e.limite)],
    ['Tiempo transcurrido', fmtH(e.horas) + ' (excedido por ' + fmtH(e.horas - e.limite) + ')'], ['Estado en Azure', b.e || ''], ['Asignado en Azure', b.ad || '—'], ['Desarrollador del proyecto', (p.desarrollador && p.desarrollador.nombre) || '—']];
  const text = 'Hola,\n\nEl bug #' + b.id + ' superó el tiempo máximo de atención (ANS) acordado según su prioridad y sigue sin resolverse.\n\n' + lin.map(x => x[0] + ': ' + x[1]).join('\n') + (url ? '\n\nBug en Azure DevOps: ' + url : '') +
    '\n\nPor favor revisarlo hoy y actualizar su estado en Azure DevOps.' + (rec ? '\n(Este es un recordatorio: el bug sigue abierto.)' : '') + '\n\nCordialmente,\nEquipo de QA';
  const html = 'Hola,<br><br>El bug <b>#' + esc(b.id) + '</b> superó el tiempo máximo de atención (<b>ANS</b>) acordado según su prioridad y <b>sigue sin resolverse</b>.<br><br><table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:13px">' +
    lin.map(x => '<tr><td style="padding:4px 10px;border:1px solid #ddd;background:#f6f6f6"><b>' + esc(x[0]) + '</b></td><td style="padding:4px 10px;border:1px solid #ddd">' + esc(x[1]) + '</td></tr>').join('') + '</table>' +
    (url ? '<br><a href="' + esc(url) + '">Abrir el bug en Azure DevOps</a>' : '') + '<br><br>Por favor revisarlo hoy y actualizar su estado en Azure DevOps.' + (rec ? '<br><i>Este es un recordatorio: el bug sigue abierto.</i>' : '') + '<br><br>Cordialmente,<br><b>Equipo de QA</b>';
  return { subject, text, html };
}

async function correosDe(ids) {
  const list = Array.from(new Set(ids.filter(x => x != null).map(Number).filter(Number.isInteger))); if (!list.length) return new Map();
  const r = await db.q('SELECT id, email FROM users WHERE id = ANY($1::int[])', [list]);
  return new Map(r.rows.map(x => [x.id, String(x.email || '').trim().toLowerCase()]));
}
let running = false, ultimo = null;
/* Revisa los bugs abiertos de todos los proyectos abiertos. opts: { enviar, now, force } */
async function tick(opts) {
  opts = opts || {}; const res = { revisados: 0, vencidos: 0, enviados: 0, recordatorios: 0, sinDestino: 0, errores: 0 };
  if (running) return res; if (String(process.env.BUG_ANS_AVISOS || '').toLowerCase() === 'off') return res;
  if (!opts.force && !horario.enHorario(opts.now)) return res;
  running = true;
  try {
    const enviar = opts.enviar || require('./ambientes').sendMail;
    if (!opts.enviar && !require('./ambientes').status().correo) return res;
    const now = opts.now || new Date(), horasRec = Math.max(1, Number(process.env.BUG_ANS_HORAS_RECORDATORIO) || 24);
    const cfgDoc = await store.getDoc('config', 'ans'), cfg = mergeAns(cfgDoc && cfgDoc.data);
    const projects = await store.listDocs('projects'), docs = new Map((await store.listDocs('azure_bugs')).map(r => [r.id, r.data]));
    const state = new Map((await store.listDocs('bug_ans')).map(r => [r.id, r.data]));
    const open = projects.filter(r => r.data && !r.data.cerradoEn && !r.data.desestimadoEn && r.data.status !== 'certificado');
    const uids = []; open.forEach(r => { const a = r.data.asignacion || {}; ['pmoLider', 'analista'].forEach(k => a[k] && uids.push(a[k].id)); });
    const mails = await correosDe(uids);
    for (const pr of open) {
      const p = pr.data, doc = docs.get(pr.id); if (!doc || !Array.isArray(doc.bugs) || !doc.bugs.length) continue;
      const over = p.bugPrio && typeof p.bugPrio === 'object' ? p.bugPrio : {}, a = p.asignacion || {};
      for (const b of doc.bugs) {
        if (!b || !b.id || isClosedState(b.e)) continue;
        res.revisados++;
        const ev = evalBug(b, cfg, now, over); if (ev.estado !== 'vencido') continue;
        res.vencidos++;
        const key = pr.id + '_' + b.id, st = state.get(key) || {}, last = st.ultimo ? Date.parse(st.ultimo) : 0;
        if (last && (now.getTime() - last) < horasRec * 3600000) continue;
        const to = Array.from(new Set([p.desarrollador && p.desarrollador.correo, b.am, a.pmoLider && mails.get(Number(a.pmoLider.id)), a.analista && mails.get(Number(a.analista.id))]
          .map(x => String(x || '').trim().toLowerCase()).filter(x => MAIL_OK.test(x))));
        if (!to.length) { res.sinDestino++; continue; }
        const bb = (b.pj && doc.webBases && doc.webBases[b.pj]) || doc.webBase || '';
        const m = mensaje({ b, ev, p, pr: bugPriority(b, over), url: bb ? bb + b.id : '', n: st.n || 0 });
        const nuevo = { n: (st.n || 0) + 1, ultimo: now.toISOString(), primero: st.primero || now.toISOString(), to: to.join(', '), proyecto: p.name || '', bug: b.id };
        await store.setDoc('bug_ans', key, nuevo, 'sistema');           // se marca antes de enviar: si el servidor se reinicia no se duplica
        try { await enviar({ to: to.join(', '), subject: m.subject, text: m.text, html: m.html }); if (st.n) res.recordatorios++; else res.enviados++; }
        catch (e) { res.errores++; await store.setDoc('bug_ans', key, st.n ? st : { n: 0, ultimo: '' }, 'sistema').catch(() => {}); console.error('Aviso de ANS (bug ' + b.id + '): ' + (e && e.message)); }
      }
    }
    ultimo = Object.assign({ en: now.toISOString() }, res);
    return res;
  } finally { running = false; }
}
/* «Disparo suave»: la cola de correo se consulta cada minuto, así que a lo sumo cada 10 minutos se revisan los bugs. */
let ultimoDisparo = 0;
function disparar() {
  const ahora = Date.now(); if (ahora - ultimoDisparo < 10 * 60000) return; ultimoDisparo = ahora;
  tick().catch(e => console.error('Avisos de ANS: ' + (e && e.message)));
}
let timer = null;
function startScheduler() {
  if (timer || String(process.env.BUG_ANS_AVISOS || '').toLowerCase() === 'off') return;
  const run = () => tick().catch(e => console.error('Avisos de ANS: ' + (e && e.message)));
  setTimeout(run, 90000).unref(); timer = setInterval(run, 30 * 60000); timer.unref();
}
const info = () => ({ ultimo });

module.exports = { mergeAns, severityKey, bugPriority, tierOf, hoursBetween, evalBug, isClosedState, mensaje, tick, disparar, startScheduler, info, TIER_LABEL };
