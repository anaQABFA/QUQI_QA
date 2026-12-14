# Falla de ambiente -> proyectos congelados (total / parcial)

Archivos (copiar encima, misma ruta): server.js, lib/ambientes.js, lib/novedades.js, lib/perm.js, public/app.html, public/shim.js
Luego: git add . && git commit -m "Falla de ambiente congela proyectos" && git push

Uso
- Ambientes > cambiar estado a SI: además de la descripción aparece "Proyectos que bloquea esta falla" (buscador, Total/Parcial, y "otro" para proyectos que no están en QUQI).
- Incidente abierto: bloque "Proyectos afectados" (cambiar alcance, quitar, agregar).
- Congelado total = como el congelado por prioridad (días hábiles no cuentan, sin meta diaria).
- Congelado parcial = los días cuentan, pero no se exige la meta del día.
- Al pasar la falla a NO, los proyectos se descongelan solos; si tienen otra falla abierta siguen congelados.
- Quién puede: admin, analista (solo sus proyectos), Ambientes QA y Ambientes DEV. PO y PMO no.
- Las entradas de seguimiento "Falla de ambiente" son automáticas: el analista no las edita ni borra.
- Borrar un incidente abierto (admin) también descongela.
No cambia la base de datos (usa las mismas tablas).
