# i3dNut Separador · Problemas y tareas pendientes después de la v2

> **Histórico (v2).** La lista vigente está en `10-LIMITACIONES-Y-PENDIENTES-v2.2.md`.

Ordenados por prioridad. **Severidad:** alta = puede perder datos o bloquear el lanzamiento; media = hay que hacerlo antes de abrirlo a usuarios; baja = mejora.

| # | Pendiente | Severidad | Detalle | Qué hace falta |
| --- | --- | --- | --- | --- |
| 1 | **Probar todo en Safari y en un iPhone real** | Alta | Todas las pruebas automáticas son en Chromium. Los cambios de CSS para Safari viejo, `audioSession` y el respaldo al cerrar la página no se probaron en WebKit | Recorrido manual (informe, sección 2) en tu iPhone; si es posible, correr `pruebas/tests.mjs` en un Mac con Playwright WebKit |
| 2 | **Medir la memoria con 4 pistas largas en iPhone** | Alta | Los límites `LIM` son provisionales | Safari Web Inspector: 4 pistas de 4, 5 y 6 min; ajustar `LIM.dec` |
| 3 | Pico de memoria al cambiar de tema | Media | El tema anterior sigue en RAM mientras se decodifica el nuevo (alternativa A+ en `05-ALTERNATIVAS-AUDIO-MOVIL.md`) | Decidir si se suelta antes. Es poco código |
| 4 | Progreso real en lugar de `fakeSplit` | Media | La animación "Separando pistas…" sigue siendo de tiempo fijo con un tema propio (simulación) y no se usa con pistas reales | Cuando exista el backend: mostrar los estados reales (subiendo, en cola, procesando, descargando, decodificando) |
| 5 | Interrupciones de audio de iOS | Baja (v2.1) | **Hecho en v2.1:** si el contexto deja de estar en `running` mientras suena, se pausa todo y se avisa. Probado solo simulando la suspensión en Chromium (P3) | Confirmar en un iPhone con una llamada real |
| 6 | Cuota de IndexedDB | Media | Ahora avisa si una escritura falla, pero no estima el espacio antes de guardar un tema grande ni ofrece borrar temas | `navigator.storage.estimate()` antes de guardar pistas; mostrar el espacio usado en Mis temas |
| 7 | Borrar el tema abierto | Baja | El audio sigue cargado y sonando, pero los cambios ya no se guardan (igual que en la v1) | Al borrar el tema abierto, detener y vaciar la consola, o avisar |
| 8 | La lista de Mis temas todavía lee cada registro completo | Baja | El cursor evita tener todos los audios a la vez, pero el navegador igual lee cada uno | Si hay muchos temas: separar metadatos y audio en dos stores (base v2, con migración) |
| 9 | `.i3dnut` pesado | Baja | Base64 suma un 33 %; un tema de 4 pistas puede pesar cientos de MB | Para SALA PRO, compartir el `job_id` (las pistas quedan en el servidor) en vez del audio |
| 10 | Demo no determinista | Baja | El ruido de la batería usa `Math.random()` | Semilla fija si se necesita la misma demo en las pruebas |
| 11 | Lector de pantalla | Baja | Los atributos ARIA están; no se probó con VoiceOver | Recorrido con VoiceOver |
| 12 | Service worker y manifest | Media para el producto | El Separador solo no funciona sin conexión | Se resuelve al integrarlo en la PWA de SALA |
| 13 | 5 o más pistas | Baja | `CH` y la grilla están fijos en 4 + Master | Cuando el proveedor y el precio lo justifiquen |
| 14 | Integración con SALA PRO | — | Solo diseño (`04-ARQUITECTURA-SALA-PRO.md`) | Tu autorización, etapa por etapa |
| 16 | Tiempo máximo de descarga (v2.1) | Media | Si una URL queda colgada sin responder ni cortarse, `loadStems` espera indefinidamente | Agregar un tiempo máximo con `AbortController` (por ejemplo, 2 minutos por pista) |
| 17 | Gancho `_prueba` (v2.1) | Baja | `i3dSeparador._prueba` existe solo para las pruebas automáticas | Sacarlo o esconderlo al integrar en SALA |
| 18 | Tolerancia de duración de 0,1 s (v2.1) | Baja | Es provisional | Ajustarla con pistas reales del proveedor |
| 15 | Confirmaciones de LALAL.AI | — | Resto, facturación, formatos, límites, latencia, privacidad y contrato | Consulta por escrito antes de crear una clave |

## De la Etapa 1 de seguridad de SALA (otra conversación, siguen pendientes)

- Aplicar el filtro de pagos en `mp-webhook`: solo intentos de la app y en ARS.
- Programar la limpieza diaria de ensayos vencidos (Edge Function + `pg_cron`).

No se tocaron en esta entrega.
