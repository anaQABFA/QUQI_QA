'use strict';
/* Horario de los procesos automáticos que consultan la base (recordatorios de Ambientes y sincronización con Azure).
   Fuera de la ventana no se consulta Neon, así que la base se duerme (Neon cobra cómputo mientras está despierta).
   Por defecto: lunes a sábado, de 6:00 a 20:59, hora de Colombia (UTC-5, sin horario de verano).
     SCHED_HORARIO=off  → sin restricción (corren a cualquier hora)
     SCHED_DESDE=6      → primera hora del día en que corren (0-23)
     SCHED_HASTA=21     → hora en que dejan de correr (la última revisión es antes de esta hora)
     SCHED_DOMINGO=on   → también corren los domingos
   Los botones manuales (Sincronizar, Enviar recordatorios) NO dependen de este horario. */
const num = (v, d) => { const n = parseInt(v, 10); return Number.isInteger(n) && n >= 0 && n <= 24 ? n : d; };

function config() {
  return {
    off: String(process.env.SCHED_HORARIO || '').trim().toLowerCase() === 'off',
    desde: num(process.env.SCHED_DESDE, 6),
    hasta: num(process.env.SCHED_HASTA, 21),
    domingo: String(process.env.SCHED_DOMINGO || '').trim().toLowerCase() === 'on',
  };
}
/* Día de la semana (0 = domingo) y hora en Colombia. */
function enColombia(now) {
  const d = new Date((now ? now.getTime() : Date.now()) - 5 * 3600000);
  return { dow: d.getUTCDay(), hora: d.getUTCHours() };
}
function enHorario(now) {
  const c = config();
  if (c.off) return true;
  const t = enColombia(now);
  if (t.dow === 0 && !c.domingo) return false;
  return t.hora >= c.desde && t.hora < c.hasta;
}
function descripcion() {
  const c = config();
  if (c.off) return 'sin restricción de horario';
  return (c.domingo ? 'lun–dom' : 'lun–sáb') + ' ' + c.desde + ':00–' + c.hasta + ':00 (hora Colombia)';
}
module.exports = { enHorario, descripcion, enColombia };
