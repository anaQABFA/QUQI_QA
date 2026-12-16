# Indicadores y Plan de trabajo QA

Nueva pestaña **Indicadores** (entre «Azure y ANS» y «Bitácora diaria») con dos subpestañas:

1. **Indicadores**: los 4 KPIs del Excel por analista y del equipo, mes a mes, con ponderado.
2. **Plan de trabajo QA**: carga por analista, cronograma, proyectos que vienen y cuándo terminan, backlog con estimaciones y esfuerzo por proyecto (reemplaza «Cronograma avance» y «Consolidado»).

Todo se calcula con los proyectos que ya están en QUQI (fechas de inicio, plazo, recepción, cierre, avance). Ya no se usan colores. No se tienen en cuenta congelamientos, stoppers ni bloqueos por bugs. Los proyectos desestimados no cuentan.

## Cómo se calcula cada indicador
- Cumplimiento = ejecución ÷ presupuesto (95%). Si queda por debajo del mínimo (95%) vale 0; por encima del máximo (120%) se topa. Mismas reglas del Excel (probado contra 48 celdas).
- **Pruebas realizadas (40%)**: proyectos probados ÷ proyectos planeados del mes, con la escala del Excel (≥151% = 150%, ≥111% = 130%, >100% = 110%, 100% = 100%, ≥80% = 90%, menos = 0).
- **Calidad en producción (20%)**: manual. 1 − errores atribuibles a QA ÷ temas probados con RFC de emergencia. Sin registro se asume 100%.
- **Ejecución de la planeación (35%)**: % de avance ejecutado ÷ % de avance esperado de sus proyectos. Mes actual: usa el % de QA certificado (o la entrega si no hay conteo). Meses pasados: se reconstruye con las fechas en que se recibió cada criterio.
- **Presupuesto de junta (5%)**: manual (presupuesto y ejecución). Sin registro se asume 100%.

## Datos manuales y histórico
- El administrador llena calidad y presupuesto en «Datos manuales del mes».
- Botón «Cargar histórico 2025–2026 del Excel»: carga los valores que ya tenías mes a mes (24 meses). Esos valores reemplazan al cálculo automático de ese mes.
- Los analistas se emparejan por nombre (primer nombre + último apellido): «Ana Maria Cortes» = «Ana Cortés».

## Quién ve qué
Administrador y PMO ven todo; PMO líder y analista ven solo lo de sus proyectos. Solo el administrador escribe datos manuales.

## Archivos
public/app.html, public/indic.js (nuevo), server.js, lib/perm.js, lib/store.js, lib/indicadores_historico.json (nuevo).
