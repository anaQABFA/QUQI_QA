
---

## Actualización: ausencias y coordinadora

### Vacaciones, permisos e incapacidades
- Pestaña **Indicadores > Plan de trabajo QA > Vacaciones, permisos e incapacidades**.
- Las registra el propio analista (solo ve y borra las suyas) o el administrador (puede elegir cualquier analista y borrar cualquiera). PMO y PMO líder las ven, no las editan.
- Tipos: vacaciones, día de familia, permiso, incapacidad, licencia, otro. Solo cuentan los días hábiles.
- Efecto: el fin planeado de sus proyectos se corre esos días hábiles (se marca «incluye ausencias»); el avance esperado de «Ejecución de la planeación» descuenta esos días; la carga por analista los excluye; si falta todo el mes, ese mes no se califica. Se ven como barras rayadas en el cronograma.

### Ana María (coordinadora)
- Su fila sale aparte («coordinadora · según su equipo») y ya no entra en el cálculo del equipo de analistas.
- Base: los 3 indicadores del equipo (pruebas, calidad, planeación) con pesos 40/20/35 llevados a 100%.
- Aporte por pruebas: cada proyecto que prueba ella (asignado) o ayuda a probar (apoyo en su bitácora del mes) suma un puntaje aparte; un proyecto no se cuenta dos veces.
- Automatizaciones: planeado y ejecutado del mes (manual, admin). Cumplimiento = ejecutado ÷ planeado (mín. 80%, máx. 100%) × peso, y se suma al ponderado.
- **Valores de partida por confirmar:** 5% por proyecto y 5% de peso para automatizaciones. Se cambian en «Coordinadora y aportes» (panel de datos manuales, admin); valen para todos los meses.
- Ponderado de ella = base + aporte por pruebas + aporte de automatizaciones.
