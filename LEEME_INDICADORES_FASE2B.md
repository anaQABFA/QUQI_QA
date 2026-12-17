# Fase 2b – Cronograma día por día, colores y bitácora

Archivos: `public/app.html` y `public/indic.js` (no hay cambios en server.js ni en lib/).

## Colores del plan
- Verde: probando. Amarillo: congelado por prioridad. Naranja: falla de ambiente. Azul: bug abierto (stopper o bugs abiertos de Azure).
- Rojo (nuevo): proyecto vencido sin certificar y sin bugs abiertos.
- Gris: backlog / próximo. Rosa: proyecto de avance. Cerrado: certificado.
- Si un día tiene varias causas (p. ej. congelado + falla de ambiente) la celda muestra las letras juntas (C, A, B) y un degradado.

## Cronograma día por día (Indicadores > Plan de trabajo)
- Una tabla como la del Excel: una fila "Estimado" y una "Real" por proyecto, una columna por día, navegación por mes.
- Los proyectos congelados por ambiente ahora se ven (naranja, letra A); también congelado (C) y bug (B).
- Columna de hoy en rojo, fines de semana sombreados, fila de ausencias (V), cierre con ✓.
- La tabla de proyectos muestra: inicio/fin estimado, fin ajustado (el reloj se detiene mientras está pausado), inicio real, días detenido, avance y atraso.

## Bitácora
- Meta de 12 casos: no se exige si el proyecto está congelado, con bug stopper abierto o falla de ambiente, ni más allá de los casos que le quedaban por ejecutar ese día (si quedaban 5, la meta es 5; si 0, "Sin casos pendientes").
- Proyectos en paralelo: si el analista tiene 2 o más proyectos en pruebas el mismo día, la bitácora le pregunta cuál probó de mañana (8:00 am – 12:30 pm) y cuál de tarde (2:00 – 5:00 pm). Queda guardado en el día de la bitácora.
- Pendiente: la carga real todavía reparte el día en partes iguales entre proyectos activos (los turnos aún no la modifican).

## Pendiente de confirmar contigo
- Bono por proyecto 5% y peso de automatizaciones 5% (valores provisionales).
- Fase 3: aviso de las 5 pm por correo y bloqueo de la bitácora.
