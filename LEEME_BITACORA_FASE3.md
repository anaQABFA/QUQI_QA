# Fase 3 – Aviso y bloqueo de la bitácora

## Qué hace
- **5:00 pm (hora Colombia), día hábil:** correo a cada analista que todavía no completó la bitácora de ese día.
- **Mañana siguiente (desde las 8:00 am):** segundo correo a quien sigue con días cerrados pendientes.
- **Bloqueo:** al ingresar con días pendientes, el analista solo puede usar la pestaña Bitácora (las demás quedan deshabilitadas) hasta completarlos. Se desbloquea en vivo apenas llega a las horas mínimas.
- **Bitácora completa** = al menos 6 horas registradas en el día (probando, bloqueado, reunión, gestión o cita; la franja de 11 a 12:30 cuenta 1,5). Se cambia con `BITACORA_MIN_HORAS`.
- **No se exige** en fines de semana ni festivos de Colombia, en días de vacaciones/permiso/incapacidad registrados en Ausencias, ni en días que el administrador excuse (botón «Excusar este día» en la bitácora del analista).
- **Desde cuándo:** el primer día que se abre la app con esta versión (queda guardado). No se bloquea por días anteriores. Se puede fijar con `BITACORA_DESDE=AAAA-MM-DD`.

## Qué tienes que hacer
1. `git push` y espera el redespliegue.
2. Administración → Usuarios → botón **Correo** en cada analista (solo `@bancofinandina.com`). Sin correo no reciben aviso (el bloqueo sí aplica). La pestaña Bitácora te avisa quién no tiene correo.
3. Nada más si ya usas el correo en «modo cola»: tu Apps Script consulta la app cada minuto, eso mantiene despierto Render y dispara la revisión (solo actúa a las 5 pm y desde las 8 am).
   - Si tu correo va por «push» (AMB_MAIL_URL con valor), Render gratis puede dormirse: crea un cron gratuito (por ejemplo en cron-job.org) que haga `POST https://quqi-qa.onrender.com/api/ambientes-cola/bitacora` con la cabecera `Authorization: Bearer <AMB_MAIL_SECRET>` cada 10 minutos entre 7 am y 9 pm.

## Variables opcionales (Render → Environment)
`BITACORA_AVISOS=off` (sin correos) · `BITACORA_BLOQUEO=off` (sin bloqueo) · `BITACORA_MIN_HORAS=6` · `BITACORA_HORA=17` · `BITACORA_HORA2=8` · `BITACORA_DESDE` · `PUBLIC_URL` (enlace en el correo; si no, usa el de Render).

## Límites a tener presentes
- El bloqueo lo aplica la pantalla; no impide llamadas directas a la API.
- La base ya no se consulta fuera de las ventanas de aviso (Neon puede dormirse).
- Cambios en base de datos: columna `email` en usuarios (se crea sola) y colección `bit_excusas`.

## Archivos
server.js · lib/bitacora_aviso.js (nuevo) · lib/db.js · lib/store.js · lib/perm.js · lib/ambientes.js · public/app.html · public/admin.html
