# Ahorro de cómputo en Neon (QUQI_QA)

Causa: el Apps Script `procesarCola` consulta el servidor cada minuto y cada consulta tocaba la base
(DELETE + INSERT/UPDATE en `meta` + SELECT). Neon solo duerme la base tras 5 min sin actividad, así que
estuvo encendida 24 h/día y agotó las 100 CU-horas del plan gratis hacia el 17-18 de noviembre.

## Qué cambia (3 archivos en lib/, nada más)
- lib/ambientes.js
  - La cola de correo recuerda EN MEMORIA si hay pendientes. Con la cola vacía, el sondeo responde
    `{"mensajes":[]}` sin consultar la base. El Apps Script sigue igual, cada minuto.
  - El «último contacto» del script que ve el admin se lleva en memoria.
  - Los recordatorios se revisan cada 30 min (antes 10) y solo dentro del horario.
- lib/azure.js: la sincronización automática pasa a cada 60 min (antes 30) y solo dentro del horario.
  «Sincronizar ahora» y abrir un proyecto siguen funcionando a cualquier hora.
- lib/horario.js (nuevo): ventana de los procesos automáticos. Por defecto lunes a sábado,
  6:00 a 20:59, hora de Colombia. Un recordatorio que venza de noche sale a las 6:00.

## Variables en Render (opcionales)
- AZURE_SYNC_MINUTES  → si ya la tienes en 30, cámbiala a 60 o bórrala (el valor de Render manda sobre el defecto).
- AMB_REMINDER_MINUTES → igual: bórrala o ponla en 30.
- SCHED_HORARIO=off   → sin restricción de horario
- SCHED_DESDE=6, SCHED_HASTA=21 → cambian la ventana
- SCHED_DOMINGO=on    → también domingos

## Pruebas hechas (Postgres local)
- 30 sondeos seguidos con la cola vacía = 0 transacciones en la base.
- Correo encolado → se entrega → se confirma → vuelve a reposo.
- Correo encolado mientras un sondeo está en vuelo: no se pierde.
- Ventana horaria: bordes 5:59/6:00/20:59/21:00, sábado, domingo, SCHED_*.

## Después de subirlo
1. git add lib/ambientes.js lib/azure.js lib/horario.js && git commit && git push
2. Ajusta las variables de arriba en Render.
3. En Neon, en unos días, revisa «Compute» del proyecto: debería bajar a una fracción de las 6 CU-h diarias.
   Mientras Neon siga pausado (hasta el 1 de dic.) QUQI_QA no podrá guardar: sube a Launch o espera el reinicio.
