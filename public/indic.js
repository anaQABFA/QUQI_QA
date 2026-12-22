/* Indicadores de QA y plan de trabajo: lógica pura (sin DOM). La usa app.html y la prueba de Node.
   Replica la hoja «Indicadores» del Excel «Plan de trabajo QA», pero calculada con los proyectos de QUQI (sin colores).
   Como pidió Ana: NO se tienen en cuenta congelamientos, stoppers ni proyectos bloqueados por bugs. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.QIND = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* KPIs del Excel: ponderación, mínimo y máximo (cumplimiento = ejecución / presupuesto, con piso y techo). */
  const KPIS = [
    { id: 'pruebas',    corto: 'Pruebas realizadas', nombre: 'Cumplimiento en la realización de pruebas', formula: 'Requerimientos (proyectos) probados ÷ requerimientos planeados en el mes, con la escala 0–150%', pond: 0.40, min: 0.95, max: 1.2, ppto: 0.95, auto: true, desc: 'Cumplimiento en la realización de las pruebas de proyectos, mejoras y bugs del equipo de QA de la PMO. Compara los proyectos que se le asignan a cada analista en el mes con los que realmente probó. Si un proyecto se congela, queda fuera de lo exigido ese tiempo.' },
    { id: 'calidad',    corto: 'Calidad en producción', nombre: 'Calidad en la puesta en producción',        formula: '1 − (errores atribuibles a QA ÷ RFC de implementación del mes)', pond: 0.20, min: 0.95, max: 1.2, ppto: 0.95, manual: true, desc: 'Calidad en la puesta en producción: ajustes posteriores a la implementación. La penalidad se da con errores que estaban en el alcance, no se contemplaron en las pruebas y son atribuibles al equipo de QA (debieron identificarse). Se registran por proyecto y analista.' },
    { id: 'planeacion', corto: 'Ejecución de la planeación', nombre: 'Cumplimiento en la ejecución de la planeación', formula: '% de planeación ejecutado ÷ % de planeación esperado', pond: 0.35, min: 0.95, max: 1.2, ppto: 0.95, auto: true, desc: 'Cumplimiento en la ejecución de la planeación de los proyectos en los que participó el equipo de QA: el avance que se ejecutó frente al que se esperaba según las fechas estimadas, sin contar días de congelamiento, bloqueos por bugs, fallas de ambiente ni ausencias del analista.' }
  ];

  /* Escala del Excel (Consolidado 2026): ratio → ponderación final. */
  function escala(r) {
    if (r == null || !isFinite(r)) return null;
    if (r >= 1.51) return 1.5;
    if (r >= 1.11) return 1.3;
    if (r > 1) return 1.1;
    if (r === 1) return 1;
    if (r >= 0.8) return 0.9;
    return 0;
  }
  /* Cumplimiento = ejecución/presupuesto; por debajo del mínimo es 0 y por encima del máximo se topa en el máximo.
     Sin presupuesto o sin ejecución el Excel devuelve 1 (IFERROR). */
  function cumplimiento(ejec, ppto, min, max) {
    if (ejec == null || ppto == null || !(ppto > 0)) return 1;
    const r = ejec / ppto;
    if (min == null || max == null) return r;
    if (r < min) return 0;
    if (r > max) return max;
    return r;
  }
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim().split(/\s+/).filter(Boolean);
  /* «Ana Maria Cortes» y «Ana Cortés» son la misma persona: mismo primer nombre y mismo último apellido. */
  function sameName(a, b) { const x = norm(a), y = norm(b); return !!x.length && !!y.length && x[0] === y[0] && x[x.length - 1] === y[y.length - 1]; }
  const pad = n => (n < 10 ? '0' : '') + n;
  const ymKey = (y, m) => y + '-' + pad(m);
  function monthRange(ym) {
    const y = +ym.slice(0, 4), m = +ym.slice(5, 7);
    const last = new Date(y, m, 0).getDate();
    return { y, m, first: ym + '-01', last: ym + '-' + pad(last) };
  }
  function addMonths(ym, n) { const y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + n; return ymKey(y + Math.floor(m / 12), ((m % 12) + 12) % 12 + 1); }
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const mesLabel = ym => MESES[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4);
  const mesCorto = ym => MESES[+ym.slice(5, 7) - 1].slice(0, 3) + ' ' + ym.slice(2, 4);

  /* E: dependencias de la aplicación.
     isBizDay(ymd) · bizDaysBetween(a,b,inclusivo) · planEnd(inicio,dias) · toYmd(valor) · isClosed(p) · closedAt(p) · isReceived(p) · isDesest(p)
     progressAt(p, ymd|null) → % de entrega (0–100) a esa fecha (null = hoy) · qaNow(p) → % de QA certificado actual o null · today (ymd) · addDays(ymd,n) */
  function make(E) {
    const today = E.today;
    const analistaDe = p => (p && p.asignacion && p.asignacion.analista) || null;
    /* Ausencias (vacaciones, permisos, incapacidades): días hábiles en que el analista no está disponible. */
    const NOSET = new Set();
    const ausDe = uid => (E.ausencias && uid != null && E.ausencias.get(String(uid))) || NOSET;
    const ausDeP = p => { const a = analistaDe(p); return a ? ausDe(a.id) : NOSET; };
    function ausEntre(set, a, b) { if (!set.size || !a || !b) return 0; let n = 0; set.forEach(d => { if (d >= a && d <= b && E.isBizDay(d)) n++; }); return n; }
    /* Fin planeado descontando ausencias: cuenta solo días hábiles en que el analista sí está. */
    function finConAus(ini, plan, set, pau) {
      if (!ini || !(plan > 0)) return '';
      pau = pau || NOMAP;
      if (!set.size && !pau.size) return E.planEnd(ini, plan);
      let d = ini, n = 0, guard = 0;
      while (guard++ < 800) { if (E.isBizDay(d) && !set.has(d) && !pau.has(d)) { n++; if (n >= plan) return d; } d = E.addDays(d, 1); }
      return E.planEnd(ini, plan);
    }
    /* Días hábiles en [a, b] en que el proyecto sí corre: el analista está y el proyecto no está pausado. */
    function activos(w, a, b) { if (!a || !b || a > b) return 0; let n = 0; for (let d = a, g = 0; d <= b && g++ < 800; d = E.addDays(d, 1)) if (E.isBizDay(d) && !w.aus.has(d) && !w.pau.has(d)) n++; return n; }

    /* Ventanas de un proyecto (solo fechas, sin descontar congelados). */
    function ventana(p) {
      const received = E.isReceived(p), closed = E.isClosed(p);
      const ini = E.toYmd(p.testStart) || '';
      const plan = Number(p.diasPlan) > 0 ? Number(p.diasPlan) : 0;
      const aus = ausDeP(p), pau = pausasDe(p);
      const pFinBase = ini && plan ? E.planEnd(ini, plan) : '';
      const pFin = ini && plan ? finConAus(ini, plan, aus, pau) : '';
      const rec = E.toYmd(p.recibidoEn) || '';
      let rIni = '';
      if (received) { rIni = ini || rec || E.toYmd(p.createdAt) || ''; if (ini && rec && rec > ini) rIni = rec; }
      const cierre = closed ? (E.toYmd(E.closedAt(p)) || today) : '';
      let rFin = '';
      if (rIni && rIni <= today) rFin = closed ? (cierre < rIni ? rIni : cierre) : today;
      const w = { received, closed, ini, plan, pFin, pFinBase, aus, pau, rec, rIni, rFin, cierre, est: Number(p.estDias) > 0 ? Number(p.estDias) : 0, pFinX: pFin, ext: 0, extDesde: '' };
      /* Extensión automática: pasado el fin ajustado (que ya incluye las pausas y ausencias), el proyecto sigue activo hasta certificarse,
         así que el plan crece de a un día hábil por cada día que pasa. Por eso sigue apareciendo en los meses siguientes mientras no se cierre. */
      if (received && !closed && pFin && today > pFin) {
        const ult = lastBizOn(today);
        if (ult > pFin) { w.pFinX = ult; w.extDesde = E.addDays(pFin, 1); w.ext = activos(w, w.extDesde, ult); }
      }
      return w;
    }
    function lastBizOn(d) { return E.isBizDay(d) ? d : lastBiz(d); }
    /* Pausas del proyecto: Map(día hábil → 'congelado' | 'ambiente' | 'bug') que la app calcula con los congelamientos, fallas de ambiente y bugs stopper. */
    const NOMAP = new Map();
    const pausasDe = p => (E.pausas && p && E.pausas(p)) || NOMAP;
    const overlap = (a1, a2, b1, b2) => !!a1 && !!a2 && a1 <= b2 && a2 >= b1;

    /* % ejecutado y % esperado de un proyecto a una fecha de corte (0..1). */
    function ejecutadoA(p, w, ref) {
      if (w.closed && w.cierre && w.cierre <= ref) return 1;
      if (ref >= today) { const q = E.qaNow(p); return (q != null ? q : E.progressAt(p, null)) / 100; }
      return E.progressAt(p, ref) / 100;
    }
    function esperadoA(w, ref) {
      if (!w.rIni || !w.plan) return null;
      const fin = w.closed && w.cierre && w.cierre < ref ? w.cierre : ref;
      if (fin < w.rIni) return 0;
      return Math.min(1, activos(w, w.rIni, fin) / w.plan);
    }

    /* Proyectos (no desestimados) de un analista; analistaId null = todos. */
    function deAnalista(projects, aid) {
      const sel = a => {
        if (aid == null) return true;
        const id = a ? String(a.id) : null;
        if (Array.isArray(aid)) return id != null && aid.map(String).includes(id);
        if (typeof aid === 'object') return !(aid.excl || []).map(String).includes(id);
        return id != null && id === String(aid);
      };
      return projects.filter(p => !E.isDesest(p) && sel(analistaDe(p)));
    }

    const bizDaysIn = (a, b) => (a && b && a <= b) ? E.bizDaysBetween(a, b, true) : 0;
    /* Indicadores automáticos de un analista en un mes. */
    function calcMes(projects, aid, ym) {
      const R = monthRange(ym), ref = R.last < today ? R.last : today;
      const mine = deAnalista(projects, aid).map(p => ({ p, w: ventana(p) }));
      const unico = aid != null && !Array.isArray(aid) && typeof aid !== 'object';
      let bizMes = 0; for (let d = R.first; d <= R.last; d = E.addDays(d, 1)) if (E.isBizDay(d)) bizMes++;
      const ausN = unico ? ausEntre(ausDe(aid), R.first, R.last) : 0, ausente = unico && bizMes > 0 && ausN >= bizMes;
      /* planeados: la ventana planeada toca el mes; probados: la ventana real toca el mes (cerrados antes del mes no cuentan) */
      const planeadosBrutos = mine.filter(x => overlap(x.w.ini, x.w.pFinX, R.first, R.last));
      /* un proyecto pausado (congelado, falla de ambiente o bug stopper) todo el tiempo que le tocaba en el mes no se le exige */
      const enPausa = x => x.w.pau.size > 0 && activos(x.w, x.w.ini > R.first ? x.w.ini : R.first, x.w.pFinX < R.last ? x.w.pFinX : R.last) === 0;
      const planeados = planeadosBrutos.filter(x => !enPausa(x));
      const probadosBrutos = R.first > today ? [] : mine.filter(x => x.w.rIni && x.w.rIni <= ref && (!x.w.closed || x.w.cierre >= R.first));
      const probados = probadosBrutos.filter(x => !(x.w.pau.size > 0 && activos(x.w, x.w.rIni > R.first ? x.w.rIni : R.first, x.w.closed && x.w.cierre < ref ? x.w.cierre : ref) === 0 && bizDaysIn(x.w.rIni > R.first ? x.w.rIni : R.first, ref) > 0));
      const pausadosIds = planeadosBrutos.filter(enPausa).map(x => x.p.id);
      const ratio = !ausente && planeados.length ? probados.length / planeados.length : null;
      const finPlan = mine.filter(x => x.w.pFin && x.w.pFin >= R.first && x.w.pFin <= R.last);
      const finOk = finPlan.filter(x => x.w.closed && x.w.cierre && x.w.cierre <= R.last);
      /* % ejecutado vs % esperado de los proyectos en pruebas durante el mes */
      let sumE = 0, sumX = 0, n = 0; const det = [];
      probados.forEach(x => {
        if (R.first > today) return;
        const esp = esperadoA(x.w, ref); if (esp == null || esp <= 0) return;
        const eje = ejecutadoA(x.p, x.w, ref);
        sumE += eje; sumX += esp; n++;
        det.push({ id: x.p.id, nombre: x.p.name || '', ejecutado: eje, esperado: esp });
      });
      const planeacion = !ausente && n && sumX > 0 ? sumE / sumX : null;
      return {
        ym, pausadosIds, planeados: planeados.length, planeadosIds: planeados.map(x => x.p.id), probados: probados.length, probadosIds: probados.map(x => x.p.id), ratio,
        finalizarMes: finPlan.length, finalizadosMes: finOk.length,
        pruebas: ratio == null ? null : escala(ratio),
        planeacion, planeacionN: n, detalle: det,
        sinDatos: !mine.length, ausDias: ausN, ausente
      };
    }

    /* Ponderado de un analista o del equipo en un mes. `man` = doc manual del mes. key = id de analista o 'equipo'. */
    function ponderado(auto, man, key, nombre, opts) {
      man = man || {}; opts = opts || {};
      const over = pickOver(man.over, key, nombre);
      const kp = {};
      let tot = 0, pesoUsado = 0;
      KPIS.forEach(k => {
        if (opts.only && !opts.only.includes(k.id)) return;
        let ejec = null, ppto = k.ppto, fuente = 'sin datos', extra = null;
        if (k.id === 'pruebas') {
          if (over.pruebas != null) { ejec = over.pruebas; fuente = 'manual'; }
          else if (auto && auto.pruebas != null) { ejec = auto.pruebas; fuente = 'QUQI'; }
        } else if (k.id === 'planeacion') {
          if (over.planeacion != null) { ejec = over.planeacion; fuente = 'manual'; }
          else if (auto && auto.planeacion != null) { ejec = auto.planeacion; fuente = 'QUQI'; }
        } else if (k.id === 'calidad') {
          let c = pickManual(man.calidad, key, nombre) || {};
          const EM = man.errMap || {};   /* errores atribuibles a QA registrados por proyecto (si hay registro del analista, manda sobre el número manual) */
          if (key !== 'equipo' && EM[key] != null) c = { err: EM[key], prob: c.prob };
          if (key === 'equipo') {   /* el equipo suma los registros de sus analistas (sin la coordinadora) */
            const ex = (opts.exclIds || []).map(String); let e = 0, pr = 0;
            const ids = new Set(Object.keys(man.calidad || {}).filter(id => id !== 'equipo' && id.indexOf('n:') !== 0));
            Object.keys(EM).forEach(id => ids.add(id));
            ids.forEach(id => { if (ex.includes(id)) return; const cc = (man.calidad || {})[id] || {}; e += EM[id] != null ? EM[id] : (Number(cc.err) || 0); pr += Number(cc.prob) || 0; });
            if (pr > 0 && !c.prob) c = { err: e, prob: pr };
          }
          if (over.calidad != null) { ejec = over.calidad; fuente = 'manual'; }
          else if (c.prob != null && Number(c.prob) > 0) { ejec = 1 - (Number(c.err) || 0) / Number(c.prob); fuente = 'manual'; extra = c; }
          else { ejec = null; fuente = 'sin registro (se asume 100%)'; }
        }
        const manualSin = k.manual && ejec == null;
        const cum = ejec == null ? (manualSin ? 1 : null) : cumplimiento(ejec, ppto, k.min, k.max);
        kp[k.id] = { id: k.id, ejec, ppto, cum, fuente, extra, pond: k.pond };
        if (cum != null) { tot += cum * k.pond; pesoUsado += k.pond; }
      });
      return { kpis: kp, ponderado: pesoUsado > 0 ? tot / pesoUsado : null, peso: pesoUsado };
    }
    function pickOver(over, key, nombre) {
      if (!over) return {};
      if (over[key]) return over[key];
      for (const k of Object.keys(over)) if (k.indexOf('n:') === 0 && nombre && sameName(k.slice(2), nombre)) return over[k];
      return {};
    }
    function pickManual(obj, key, nombre) {
      if (!obj) return null;
      if (obj[key]) return obj[key];
      for (const k of Object.keys(obj)) if (k.indexOf('n:') === 0 && nombre && sameName(k.slice(2), nombre)) return obj[k];
      return null;
    }

    /* Analistas presentes en los proyectos visibles. */
    function analistas(projects) {
      const m = new Map();
      projects.forEach(p => { const a = analistaDe(p); if (a && a.id != null && !m.has(String(a.id))) m.set(String(a.id), { id: String(a.id), name: a.name || ('Analista ' + a.id) }); });
      return Array.from(m.values()).sort((x, y) => x.name.localeCompare(y.name, 'es'));
    }

    /* Carga de un analista en un mes: cada día hábil se reparte en partes iguales entre los proyectos activos ese día.
       planeada = según fechas planeadas; real = según fechas reales (solo hasta hoy). Devuelve fracciones del mes (1 = todo el mes). */
    function carga(projects, aid, ym) {
      const R = monthRange(ym);
      const mine = deAnalista(projects, aid).map(p => ({ p, w: ventana(p) }));
      const days = []; for (let d = R.first; d <= R.last; d = E.addDays(d, 1)) if (E.isBizDay(d)) days.push(d);
      const plan = new Map(), real = new Map(); let totPlan = 0, totReal = 0, diasReal = 0, diasAus = 0;
      const aus = (aid != null && !Array.isArray(aid) && typeof aid !== 'object') ? ausDe(aid) : NOSET;
      days.forEach(d => {
        if (aus.has(d)) { diasAus++; if (d <= today) diasReal++; return; }
        const ap = mine.filter(x => x.w.ini && x.w.pFinX && x.w.ini <= d && d <= x.w.pFinX && !x.w.pau.has(d));
        ap.forEach(x => plan.set(x.p.id, (plan.get(x.p.id) || 0) + 1 / ap.length));
        if (ap.length) totPlan++;
        if (d <= today) {
          diasReal++;
          const ar = mine.filter(x => x.w.rIni && x.w.rFin && x.w.rIni <= d && d <= x.w.rFin && !x.w.pau.has(d));
          ar.forEach(x => real.set(x.p.id, (real.get(x.p.id) || 0) + 1 / ar.length));
          if (ar.length) totReal++;
        }
      });
      const n = days.length || 1;
      const rows = [];
      const ids = new Set([...plan.keys(), ...real.keys()]);
      ids.forEach(id => { const o = mine.find(x => x.p.id === id); rows.push({ id, nombre: o ? o.p.name : id, planeado: (plan.get(id) || 0) / n, real: real.has(id) ? real.get(id) / n : (R.first > today ? null : 0) }); });
      rows.sort((a, b) => (b.planeado + (b.real || 0)) - (a.planeado + (a.real || 0)));
      return { ym, diasHabiles: days.length, diasReales: diasReal, ausencia: diasAus / n, diasAusente: diasAus, planeado: totPlan / n, real: R.first > today ? null : totReal / n, disponible: Math.max(0, 1 - totPlan / n - diasAus / n), rows };
    }

    /* Plan de trabajo: una fila por proyecto no cerrado ni desestimado (y los cerrados en el rango pedido). */
    function plan(projects, opts) {
      opts = opts || {};
      const rows = projects.filter(p => !E.isDesest(p)).map(p => {
        const w = ventana(p), a = analistaDe(p);
        let estado = 'backlog';
        if (w.closed) estado = 'cerrado'; else if (w.received) estado = (w.rIni && w.rIni > today) ? 'proximo' : 'en_pruebas';
        else if (w.ini && w.ini <= today) estado = 'backlog';
        const atraso = (!w.closed && w.pFin && w.pFin < today) ? E.bizDaysBetween(E.addDays(w.pFin, 1), today, true) : 0;
        const refEsp = w.closed ? (w.cierre || today) : today;
        const esp = esperadoA(w, refEsp);
        const eje = w.received || w.closed ? ejecutadoA(p, w, w.closed && w.cierre && w.cierre < today ? w.cierre : today) : null;
        /* días pausados desde que empezó la prueba real hasta hoy o el cierre */
        const cnt = { congelado: 0, bug: 0, ambiente: 0, definicion: 0 };
        if (w.rIni) { const hasta = w.closed && w.cierre && w.cierre < today ? w.cierre : today; w.pau.forEach((t, d) => { if (d >= w.rIni && d <= hasta && cnt[t] != null) cnt[t]++; }); }
        const pausaHoy = estado === 'en_pruebas' ? (w.pau.get(today) || (E.isBizDay(today) ? '' : (lastPausa(w, today) || ''))) : '';
        /* causas día por día (un día puede tener varias: congelado, falla de ambiente, bug, o falla de ambiente parcial que no frena el plazo) */
        const det = E.pausasDet ? E.pausasDet(p) : null, dias = {};
        if (det && w.rIni) det.forEach((t, d) => { if (d >= w.rIni && d <= (w.closed && w.cierre && w.cierre < today ? w.cierre : today)) dias[d] = t; });
        const causasHoy = estado === 'en_pruebas' && det ? (det.get(today) || (E.isBizDay(today) ? [] : (det.get(lastBiz(today)) || []))).filter(t => t !== 'parcial') : (pausaHoy ? [pausaHoy] : []);
        const bugsAb = E.bugsAbiertos ? E.bugsAbiertos(p) : 0;
        /* colores: gris backlog/próximo · verde probando · amarillo congelado o falla de ambiente · azul bug abierto · rosa proyecto de avance */
        let color = 'gris';
        if (estado === 'cerrado') color = 'cerrado';
        else if (estado === 'en_pruebas') {
          const cs = causasHoy.length ? causasHoy : (pausaHoy ? [pausaHoy] : []);
          if (cs.includes('bug')) color = 'azul';
          else if (cs.includes('ambiente')) color = 'naranja';
          else if (cs.includes('congelado') || cs.includes('definicion')) color = 'amarillo';
          else if (w.pFin && today > w.pFin) color = bugsAb > 0 ? 'azul' : 'rojo';   /* llegó el día de certificar y no se certificó: por bugs abiertos (azul) o vencido sin razón (rojo) */
          else color = 'verde';
        }
        const CAUSA = { bug: 'bug stopper abierto', ambiente: 'falla de ambiente (total)', congelado: 'congelado por prioridad', definicion: 'definición pendiente' };
        const cz = causasHoy.length ? causasHoy : (pausaHoy ? [pausaHoy] : []);
        const motivo = cz.length ? 'Detenido por: ' + cz.map(c => CAUSA[c]).join(' + ') : color === 'azul' ? 'Pasó la fecha de certificación y hay bugs abiertos' : color === 'rojo' ? 'Venció la fecha de certificación y no se ha certificado' : '';
        return {
          id: p.id, nombre: p.name || '', analistaId: a ? String(a.id) : '', analista: a ? a.name : 'Sin analista', estado, color, motivo, pausa: pausaHoy, causas: cz, dias, avance: false,
          recibido: w.rec || '', inicio: w.ini || '', finPlan: w.pFin || '', finPlanBase: w.pFinBase || '',
          finExt: w.pFinX || w.pFin || '', diasExt: w.ext, extDesde: w.extDesde,
          entregaVencida: !w.received && !w.closed && !!w.ini && w.ini < today,
          primeraEntrega: p.primeraEntrega || (p.reprog && p.reprog[0] && p.reprog[0].de) || (!w.received ? (w.ini || '') : ''),
          reprogN: Array.isArray(p.reprog) ? p.reprog.length : 0, recibidoMomento: p.recibidoMomento || '',
          conAusencia: !!(w.pFin && w.pFinBase && w.pFin !== w.pFinBase && w.aus.size), conPausa: !!(w.pFin && w.pFinBase && w.pFin !== w.pFinBase && w.pau.size),
          inicioReal: w.rIni && w.rIni <= today ? w.rIni : '', cierre: w.cierre || '', diasPausa: cnt,
          segmentos: w.rIni && w.rIni <= today ? segmentos(w, today) : [],
          estDias: w.est, plazo: w.plan, ejecutado: eje, esperado: esp, atraso, hus: (p.historias || []).length, bugsAbiertos: bugsAb
        };
      });
      /* Proyecto de avance (rosa): si un analista tiene todo lo que está en pruebas detenido, adelanta el próximo para que no quede vacío. */
      const porAn = new Map(); rows.forEach(r => { if (!r.analistaId) return; if (!porAn.has(r.analistaId)) porAn.set(r.analistaId, []); porAn.get(r.analistaId).push(r); });
      porAn.forEach((rs, aid) => {
        const enPr = rs.filter(r => r.estado === 'en_pruebas');
        if (!enPr.length || enPr.some(r => r.color === 'verde' || r.color === 'rojo')) return;
        if (ausDe(aid).has(today)) return;
        const sig = rs.filter(r => r.estado === 'proximo' || r.estado === 'backlog').sort((x, y) => (x.inicio || '9999').localeCompare(y.inicio || '9999') || (x.recibido || '9999').localeCompare(y.recibido || '9999'))[0];
        if (sig) { sig.color = 'rosa'; sig.avance = true; sig.motivo = 'Proyecto de avance: el analista tiene detenido lo que estaba probando'; }
      });
      return rows;
    }
    function lastBiz(d) { for (let i = 0, x = d; i < 6; i++) { x = E.addDays(x, -1); if (E.isBizDay(x)) return x; } return d; }
    function lastPausa(w, d) { for (let i = 0, x = d; i < 4; i++) { x = E.addDays(x, -1); if (E.isBizDay(x)) return w.pau.get(x) || ''; } return ''; }
    /* Tramos del tiempo real: 'activo' y cada tipo de pausa, por días de calendario (fines de semana heredan el tramo anterior). */
    function segmentos(w, hoy) {
      const fin = w.closed && w.cierre && w.cierre < hoy ? w.cierre : hoy, out = [];
      let cur = null, prev = 'activo';
      for (let d = w.rIni, g = 0; d <= fin && g++ < 800; d = E.addDays(d, 1)) {
        const t = E.isBizDay(d) ? (w.pau.get(d) || 'activo') : prev; prev = t;
        if (cur && cur.tipo === t) cur.hasta = d; else { cur = { desde: d, hasta: d, tipo: t }; out.push(cur); }
      }
      return out;
    }

    /* Ponderado de la coordinadora: los 3 indicadores del equipo de QA (pesos 40/20/35 llevados a 100%) más dos aportes que se suman:
       · pruebas: cada proyecto que ella prueba (asignado) o ayuda a probar (apoyo en la bitácora) suma `cfg.bonoProyecto`
       · automatizaciones: cumplimiento (ejecución ÷ presupuesto) × `cfg.pesoAuto`
       ctx.coordIds = ids que corresponden a ella entre los analistas; ctx.apoyoPids = proyectos donde registró apoyo ese mes. */
    function coord(projects, ym, man, cfg, ctx) {
      cfg = cfg || {}; ctx = ctx || {}; man = man || {};
      const coordIds = (ctx.coordIds || []).map(String);
      const equipoSel = { excl: coordIds };
      const au = calcMes(projects, equipoSel, ym);
      const base = ponderado(au, man, 'equipo', 'Equipo', { only: ['pruebas', 'calidad', 'planeacion'], exclIds: coordIds });
      const propios = new Set();
      coordIds.forEach(id => { const c = calcMes(projects, id, ym); (c.probadosIds || []).forEach(x => propios.add(x)); });
      const apoyo = (ctx.apoyoPids || []).filter(x => !propios.has(x));
      const nProy = propios.size + apoyo.length;
      const bp = Number(cfg.bonoProyecto) || 0, pa = Number(cfg.pesoAuto) || 0;
      const bonoPruebas = nProy * bp;
      const a = man.auto || {};
      const tieneAuto = a.ppto != null && a.ejec != null && Number(a.ppto) > 0;
      const cumAuto = tieneAuto ? cumplimiento(Number(a.ejec), Number(a.ppto), 0.8, 1.0) : null;
      const bonoAuto = cumAuto == null ? 0 : cumAuto * pa;
      const total = base.ponderado == null ? null : base.ponderado + bonoPruebas + bonoAuto;
      return { au, base, propios: propios.size, apoyo: apoyo.length, nProy, bonoProyecto: bp, bonoPruebas, auto: tieneAuto ? { ppto: Number(a.ppto), ejec: Number(a.ejec), cum: cumAuto } : null, pesoAuto: pa, bonoAuto, total };
    }

    return { calcMes, ponderado, analistas, carga, plan, ventana, deAnalista, coord, ausDe, ausEntre };
  }

  return { KPIS, escala, cumplimiento, sameName, monthRange, addMonths, ymKey, mesLabel, mesCorto, make };
});
