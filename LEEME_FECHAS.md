# Fechas de los proyectos: entrega a QA, reprogramación y días adicionales

Archivos: `public/app.html`, `public/indic.js`, `lib/novedades.js`. Después de aplicarlos: `git push`.
(Este paquete ya incluye tu versión actual de «congelado por definición», con el campo `motivoCong`: se respetó y se completó.)

## 1. Dónde se ve
- Detalle del proyecto: nuevo panel **«Fechas del proyecto»** (línea de tiempo: cargado, primera entrega a QA, cada reprogramación con su motivo, recibido mañana/tarde, inicio del conteo, fin estimado, días detenidos, días extra por definición, días adicionales sin certificar y cierre).
- Plan de trabajo QA: columnas **Entrega a QA** (primera fecha, reprogramaciones, mañana/tarde) y **Días adicionales**; insignia «Entrega vencida».
- Cronograma día por día: los días adicionales salen rayados en rojo en la fila «Estimado».

## 2. Fecha de entrega a QA que no se cumple
- Si la fecha de entrega a QA pasa y el proyecto no se recibió, aparece el aviso **«Venció la fecha de entrega a QA»**.
- Botón «Reprogramar entrega a QA» (también disponible antes de que venza): pide **nueva fecha**, **motivo de lista** (desarrollo no entregó, entrega menos del 70 %, ambiente no disponible, cambio de prioridad, definición pendiente, otro) y detalle (obligatorio si es «otro»).
- La fecha anterior **no se borra**: la primera queda como «primera fecha de entrega a QA» y cada cambio queda en el historial.
- En proyectos no recibidos, «Editar plazo» ya no cambia la fecha de entrega: solo los días (la fecha se mueve únicamente reprogramando).

## 3. Cuándo empieza a contar
Al recibir en QA se elige la hora de llegada (por omisión, por la hora del clic: antes de las 12:30 pm Colombia = mañana):
- **Mañana**: el día de recepción es el día 1 (se prueba esa tarde).
- **Tarde**: el conteo empieza el siguiente día hábil.
Se muestra una vista previa («día 1 … fin estimado …») y se puede corregir. «Deshacer recepción» restaura la fecha de entrega que había.

## 4. Fin del plan sin certificar
- Al día siguiente de cumplirse el fin ajustado (ya descontadas las causas: congelado, bugs, ambiente, definición, ausencias), si el proyecto sigue abierto se suma **+1 día hábil por cada día activo**, mientras no se certifique.
- Si cambia el mes, **sigue apareciendo** en la carga y el cronograma de los meses siguientes hasta que se cierre.
- **Definición**: en Seguimiento diario → «Congelado» → motivo «Definición» pide qué definición se espera, **días de prueba que se agregan** y **fecha en que se entrega de nuevo a QA**. El reloj se detiene (no cuentan los días), el plan crece en esos días y la fecha anterior se conserva. Cuando llega la fecha, el aviso invita a confirmar con «Reanudar». Si se borra la anotación, los días extra salen del plan.

## Notas
- El KPI «planeados» usa la fecha de entrega vigente (la reprogramada); el mes originalmente planeado no se conserva en el KPI.
- La carga real sigue repartiendo los días en partes iguales.
- Las definiciones registradas antes (sin días ni fecha) siguen funcionando igual.
- La versión del artefacto de Claude no se actualizó con esto.
