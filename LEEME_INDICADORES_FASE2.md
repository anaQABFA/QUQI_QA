# Indicadores — Fase 2 (congelamientos, colores y fechas)

Solo cambian `public/app.html` y `public/indic.js`.

## Lo que paraliza el reloj de un proyecto
- Congelado por prioridad (de «congelado» a «reanudado»).
- Falla de ambiente **total** abierta o cerrada (la parcial no frena el plazo).
- Bug stopper abierto (de la fecha del bloqueo a la fecha en que se marca resuelto).
Cada día hábil con alguna de esas pausas no cuenta: ni para el avance esperado ni para el fin ajustado. Las ausencias del analista se descuentan igual. Un mismo día con dos causas cuenta una vez.

## Dos tipos de fechas
- **Estimadas**: inicio y fin del plan (inicio de pruebas + días planeados).
- **Ajustada / real**: «fin ajustado» (el estimado corrido por pausas y ausencias), inicio real y cierre; el cronograma muestra el tramo corrido rayado y los días reales por colores.

## Colores del plan
Verde probando · Amarillo congelado o falla de ambiente · Azul bug stopper abierto, o pasó la fecha de certificar y hay bugs abiertos en Azure · Gris backlog o próximo · Rosa proyecto de avance.
El rosa aparece cuando todo lo que el analista tenía en pruebas está detenido: se marca el próximo proyecto por fecha para que no quede vacío (no aplica si está ausente hoy).

## Efecto en los indicadores
- Pruebas realizadas: un proyecto detenido durante todo el tiempo que le tocaba en el mes no se exige (ni cuenta como probado). Si solo estuvo detenido parte del mes, sí cuenta.
- Ejecución de la planeación: el avance esperado no cuenta los días pausados.
- Carga por analista: el día se reparte solo entre los proyectos que sí corren.

## Pendiente de la Fase 2
La meta diaria de 12 casos y la pregunta «cuál se prueba de día y cuál de noche» cuando hay dos proyectos en paralelo ya existen en la bitácora; aquí no se tocaron.
