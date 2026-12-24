'use strict';
/* Proyectos que NO están en QUQI pero quedaron afectados por una falla de ambiente (se anotan por nombre en la falla,
   «fuera de QUQI»). Fluxor los empareja por nombre como a cualquier proyecto y así también se congelan allá.
   Solo la falla en «congelado total» congela; la parcial no (misma regla que para los proyectos de QUQI).
   Se arma desde amb_hist: cada falla abierta (sin cierreEn) es un periodo abierto; al solucionarse, se cierra. */
const db = require('./db');
const novedades = require('./novedades');
const { dayCO } = require('./azure');

const VENTANA_DIAS = 400;   /* historia suficiente para el cronograma del año; lo más viejo no aporta */

/* Pura: de los registros de amb_hist a las anotaciones tipo «amb_falla» por proyecto externo (clave del nombre). */
function anotacionesExternas(recs) {
  const porKey = new Map();
  for (const r of recs) {
    const d = r.data || {};
    const desdeFalla = dayCO(d.fecha || '') || '';
    const hasta = d.cierreEn ? (dayCO(d.cierreEn) || '') : '';
    for (const a of Array.isArray(d.afectados) ? d.afectados : []) {
      if (!a || a.projectId || !a.nombre) continue;   /* los de QUQI ya tienen su anotación en el seguimiento */
      const desde = dayCO(a.en || '') || desdeFalla;
      if (!desde) continue;
      const g = porKey.get(a.key) || { key: a.key, nombre: String(a.nombre), entries: [] };
      g.entries.push({
        tipo: 'amb_falla', fecha: desde, finFecha: hasta, alcance: a.alcance === 'parcial' ? 'parcial' : 'total',
        ambiente: [d.hoja, d.detalle].filter(Boolean).join(' · '), issue: d.issue || '', recId: r.id,
      });
      porKey.set(a.key, g);
    }
  }
  return [...porKey.values()];
}

/* Filas «fuera de QUQI» para /api/integracion/proyectos: sin porcentajes, solo su congelamiento. */
async function proyectosExternos(todayStr) {
  const r = await db.q("SELECT id, data FROM docs WHERE col='amb_hist' AND jsonb_typeof(data->'afectados')='array' AND jsonb_array_length(data->'afectados')>0");
  const limite = new Date(Date.now() - VENTANA_DIAS * 86400000).toISOString().slice(0, 10);
  const recientes = r.rows.filter(x => (dayCO((x.data || {}).fecha || '') || '9999') >= limite);
  return anotacionesExternas(recientes)
    .map(g => ({ g, cong: novedades.congelamientoDe(g.entries, todayStr) }))
    .filter(x => x.cong.periodos.length > 0)
    .map(({ g, cong }) => ({
      id: 'ext:' + g.key.replace(/^otro:/, ''), nombre: g.nombre, estado: 'externo', estadoEtiqueta: 'Fuera de QUQI', cerrado: false,
      externo: true, recibidoEn: null, inicioPruebas: null, pctEntrega: null, pctQaCertificado: null, pctProbado: null, pctExito: null,
      casos: null, fuentePruebas: null, pruebasActualizadoEn: null, actualizadoEn: null, tiempoPruebas: null, bugs: null, planPruebasUrl: null,
      congelamiento: cong,
    }));
}

module.exports = { anotacionesExternas, proyectosExternos };
