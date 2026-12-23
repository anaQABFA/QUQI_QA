# Bugs (prioridad Azure + ANS + correo), bitácora e informe de Ambientes

## 1. Prioridad de bugs traídos de Azure
- Se usa el campo Priority de Azure: 0 = Crítica, 1 = Alta, 2 = Media, 3 (y 4) = Baja. Sin prioridad se usa la severidad.
- El ANS (horas) de cada bug sale de su prioridad efectiva.
- En la tabla «Bugs de Azure» de cada proyecto lo único editable es la **prioridad** (P0–P3, o «Volver a la de Azure»). Admin y analista. No toca Azure: se guarda en el proyecto (`bugPrio`) y se aplica al ANS, al resumen y a la certificación. Nueva columna «ANS» (Vencido / Incumple / Cumple / En curso).

## 2. Desarrollador por proyecto
- Panel «Desarrollador» en cada proyecto (nombre + correo @bancofinandina.com).

## 3. Correo cuando un bug vence su ANS
- Revisa cada 30 min (y cuando el Apps Script consulta la cola), en horario laboral.
- Para: desarrollador del proyecto, desarrollador asignado al bug en Azure, PMO líder del proyecto; con copia al analista. Solo @bancofinandina.com y solo si tienen correo (usuarios: Administración → Usuarios → Correo).
- Un correo al vencer y un recordatorio cada 24 h mientras siga abierto. Proyectos cerrados y bugs cerrados/nuevos no generan aviso.
- Variables opcionales: `BUG_ANS_AVISOS=off` (apaga), `BUG_ANS_HORAS_RECORDATORIO` (por defecto 24).
- Endpoint de prueba (admin): `POST /api/ambientes-cola/bugs-ans`.

## 4. Bitácora
- Se quitó «+ Bug» por hora y las columnas/tarjetas de bugs reportados.
- Ahora aparece «Bugs creados en Azure»: cantidad creada ese día por el analista (según el creador del bug en Azure), por proyecto asignado y el total. También en semana, mes y equipo (solo el conteo).
- **Los datos aparecen después de la próxima sincronización con Azure** (el servidor guarda `bugDays`, `cb`, `ad`, `am`).

## 5. Informe de Ambientes (Ambientes → Histórico → «Informe por fechas»)
- Elige desde/hasta (o un atajo) y agrupa por día, semana, mes o automático.
- **PDF**: resumen, objetivos a mejorar, qué arreglar para que nos solventen a tiempo, fallas por período (gráfico), incidentes activos y desde cuándo, fallas por servicio, recurrentes, responsables, proyectos afectados y detalle con issues.
- **Excel**: las mismas secciones como hojas, incluida la matriz de veces que falló por período.
- **ANS de ambiente** (Configuración de Ambientes): meta de solución en horas (24 por defecto), horas hábiles o corridas y jornada (8–17). Cada falla se mide contra esa meta.
- Los objetivos y recomendaciones se generan solos según los datos (cumplimiento, promedio, activas, recurrencia, falta de Issue, fuera de jornada, concentración por responsable, recordatorio vs. meta).

## Archivos
public/app.html · lib/azure.js · lib/bug_ans.js (nuevo) · lib/amb_logic.js · server.js

## Pendiente de tu lado
`git push` · rotar la contraseña de Neon · los porcentajes del bono y de automatizaciones siguen como valores provisionales.
