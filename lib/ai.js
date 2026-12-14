'use strict';
/* Proxy a la API de Gemini. La llave vive solo en el servidor (variable GEMINI_API_KEY). */
const KEY = process.env.GEMINI_API_KEY || '';
const MODELO_DEFECTO = 'gemini-3.8-flash';
/* GEMINI_MODEL admite «principal,respaldo». Al final siempre se agrega el modelo vigente por defecto: si uno ya no existe para la llave (404), se salta al siguiente. */
const MODELS = (() => { const l = String(process.env.GEMINI_MODEL || '').split(',').map(s => s.trim()).filter(Boolean); if (!l.includes(MODELO_DEFECTO)) l.push(MODELO_DEFECTO); return l; })();
let modelIdx = 0;
const MODEL = MODELS[0];
const BASE = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta';
const enabled = () => !!KEY;
const TMO = +process.env.GEMINI_TIMEOUT_MS || 90000;   /* por intento; configurable solo para pruebas */

const sleep = ms => new Promise(r => setTimeout(r, ms));
const hits = new Map();   // usuario -> [timestamps]
function rateOk(uid) {
  const now = Date.now(), arr = (hits.get(uid) || []).filter(t => now - t < 60000);
  if (arr.length >= 12) { hits.set(uid, arr); return false; }
  arr.push(now); hits.set(uid, arr); return true;
}

function parseJsonLoose(txt) {
  let t = String(txt || '').trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  try { return JSON.parse(t); } catch (e) {}
  const i = t.indexOf('{'), j = t.lastIndexOf('}');
  if (i >= 0 && j > i) { try { return JSON.parse(t.slice(i, j + 1)); } catch (e) {} }
  return null;
}

async function askJson(prompt, images) {
  if (!KEY) throw { code: 'sampling_disabled' };
  const parts = [{ text: String(prompt).slice(0, 120000) }];
  (images || []).slice(0, 6).forEach(im => {
    if (im && im.data && /^image\/(png|jpe?g|webp|gif)$/i.test(im.mime || '')) parts.push({ inlineData: { mimeType: im.mime, data: im.data } });
  });
  const kb = Math.round(parts.slice(1).reduce((n, p) => n + p.inlineData.data.length, 0) * 0.75 / 1024);
  let r, usado = '', fallo = null;
  /* Se prueba cada modelo en orden. Si uno no existe (404), no responde en 90 s o está caído (500/503), se pasa al siguiente. Solo el 404 deja fijo el cambio. */
  for (let k = modelIdx; k < MODELS.length; k++) {
    usado = MODELS[k]; fallo = null; r = null;
    const url = BASE + '/models/' + encodeURIComponent(usado) + ':generateContent';
    const gen = { temperature: 0.2, responseMimeType: 'application/json' };
    if (/gemini-2\.5-flash/i.test(usado)) gen.thinkingConfig = { thinkingBudget: 0 };   /* respuestas más rápidas y sin gastar tokens en "pensar" */
    const body = JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: gen });
    const hayMas = k < MODELS.length - 1;
    /* Google responde 429 (cuota por minuto) o 503 (sobrecarga) con frecuencia: se reintenta hasta 2 veces con espera. */
    for (let intento = 0; intento < 3; intento++) {
      const t0 = Date.now(), ctl = new AbortController(), to = setTimeout(() => ctl.abort(), TMO);
      try {
        r = await fetch(url, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY }, body });
      } catch (e) {
        clearTimeout(to); r = null;
        const tmo = e.name === 'AbortError';
        console.error('[gemini] ' + (tmo ? 'sin respuesta en ' + Math.round(TMO / 1000) + ' s' : 'error de red (' + (e.message || e.name) + ')') + ' · modelo ' + usado + ' · intento ' + (intento + 1) + ' · prompt ' + Math.round(String(prompt).length / 1000) + ' mil car. · ' + (parts.length - 1) + ' imagen(es) ~' + kb + ' KB');
        fallo = { code: tmo ? 'timeout' : 'upstream' }; break;
      }
      clearTimeout(to);
      if (!r.ok) console.error('[gemini] HTTP ' + r.status + ' · modelo ' + usado + ' · ' + (Date.now() - t0) + ' ms');
      if ((r.status === 429 || r.status === 500 || r.status === 503) && intento < 2) { await sleep(r.status === 429 ? 8000 * (intento + 1) : 2500 * (intento + 1)); continue; }
      break;
    }
    if (fallo) { if (hayMas) { console.error('[gemini] paso al modelo ' + MODELS[k + 1]); continue; } throw fallo; }
    if (r.status === 404 && hayMas) { console.error('[gemini] el modelo ' + usado + ' ya no está disponible; paso a ' + MODELS[k + 1]); modelIdx = k + 1; continue; }
    if ((r.status === 500 || r.status === 503) && hayMas) { console.error('[gemini] el modelo ' + usado + ' está caído; paso a ' + MODELS[k + 1]); continue; }
    break;
  }
  if (r.status === 429) throw { code: 'rate_limited' };
  if (r.status === 400 || r.status === 403 || r.status === 404) {
    let m = ''; try { m = (await r.json()).error.message; } catch (e) {}
    console.error('[gemini] ' + r.status + ' ' + m);
    throw { code: r.status === 400 ? (/api key/i.test(m) ? 'bad_key' : 'bad_request') : r.status === 404 ? 'bad_model' : 'bad_key' };
  }
  if (!r.ok) { console.error('[gemini] HTTP ' + r.status); throw { code: 'upstream' }; }
  const j = await r.json();
  const fin = ((j.candidates || [])[0] || {}).finishReason;
  if (fin && fin !== 'STOP') console.error('[gemini] finishReason ' + fin);
  const txt = (((j.candidates || [])[0] || {}).content || {}).parts;
  const out = Array.isArray(txt) ? txt.map(p => p.text || '').join('') : '';
  if (!out.trim()) throw { code: 'empty_completion' };
  const data = parseJsonLoose(out);
  if (data == null) throw { code: 'invalid_json' };
  return data;
}

/* Diagnóstico para el administrador: qué modelos ve la llave y cuánto tarda cada uno con una pregunta mínima. */
async function diagnostico(probar) {
  if (!KEY) return { ok: false, error: 'Falta GEMINI_API_KEY en Render.' };
  const out = { configurados: MODELS.slice(), activo: MODELS[Math.min(modelIdx, MODELS.length - 1)], pruebas: [], disponibles: [] };
  try {
    const c = new AbortController(), to = setTimeout(() => c.abort(), 20000);
    const r = await fetch(BASE + '/models?pageSize=200', { signal: c.signal, headers: { 'x-goog-api-key': KEY } }); clearTimeout(to);
    if (r.ok) out.disponibles = ((await r.json()).models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent') && /flash|pro/i.test(m.name) && !/image|tts|embed|live|audio|robotics|computer|vision|thinking-exp/i.test(m.name)).map(m => String(m.name).replace(/^models\//, ''));
    else out.listaError = 'HTTP ' + r.status;
  } catch (e) { out.listaError = e.name === 'AbortError' ? 'la lista de modelos no respondió en 20 s' : String(e.message || e.name); }
  const lista = (probar && probar.length ? probar : MODELS).slice(0, 5);
  await Promise.all(lista.map(async m => {
    const t0 = Date.now(), c = new AbortController(), to = setTimeout(() => c.abort(), 40000), gen = { temperature: 0, responseMimeType: 'application/json' };
    if (/gemini-2\.5-flash/i.test(m)) gen.thinkingConfig = { thinkingBudget: 0 };
    try {
      const r = await fetch(BASE + '/models/' + encodeURIComponent(m) + ':generateContent', { method: 'POST', signal: c.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY }, body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Responde solo con este JSON: {"ok": true}' }] }], generationConfig: gen }) });
      let det = ''; if (!r.ok) { try { det = (await r.json()).error.message.slice(0, 140); } catch (e) {} }
      out.pruebas.push({ modelo: m, ok: r.ok, http: r.status, ms: Date.now() - t0, detalle: det });
    } catch (e) { out.pruebas.push({ modelo: m, ok: false, ms: Date.now() - t0, detalle: e.name === 'AbortError' ? 'sin respuesta en 40 s' : String(e.message || e.name) }); }
    finally { clearTimeout(to); }
  }));
  out.ok = out.pruebas.some(p => p.ok);
  return out;
}

module.exports = { enabled, askJson, rateOk, diagnostico, MODEL };
