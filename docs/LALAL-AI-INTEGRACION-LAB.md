# LALAL.AI — especificación de integración en SALA LAB

**Fecha:** 29-12-2026  
**Estado:** especificación técnica para LAB; no implementada.  
**Rama de documentación:** `feature/lab-sala-simulated-adapter`  
**Proveedor seleccionado:** LALAL.AI API v1.1.0.

## 1. Alcance y límites de esta etapa

Esta especificación habilita el desarrollo de la integración en LAB, aislada de producción.

- No desplegar ni modificar Supabase de producción.
- No hacer merge de PR #4 ni PR #6.
- No ejecutar llamadas de separación ni consumir los 100 minutos de prueba.
- No modificar todavía los límites comerciales de Gratis o Pro.
- La prueba desde el segundo celular continúa postergada.
- La clave de LALAL.AI debe existir únicamente como secreto del backend cuando se autorice una prueba real; nunca en frontend, repositorio, logs ni documentación.

## 2. Contrato público verificado de LALAL.AI

Documentación oficial: https://www.lalal.ai/api/v1/docs/  
Especificación OpenAPI: https://www.lalal.ai/api/v1/openapi.json  
Versión documentada: API v1.1.0 / OpenAPI 3.1.0.

Secuencia asíncrona:

1. `POST /api/v1/upload/`: subir el archivo binario. La documentación indica límite máximo de 10 GB y uso de `Content-Disposition: attachment; filename=...`. La respuesta entrega un `source_id`.
2. `POST /api/v1/split/multistem/`: iniciar una tarea con `source_id`, `presets.stem_list` y una `idempotency_key` UUID opcional.
3. `POST /api/v1/check/`: consultar uno o más `task_ids`. Admite hasta 200 IDs por petición y hasta 30 peticiones por minuto. El historial y los enlaces están disponibles durante 24 horas después de finalizar.
4. Descargar cada resultado usando la URL devuelta y el mismo encabezado `X-License-Key`.
5. `POST /api/v1/delete/`: eliminar el original y resultados del almacenamiento del proveedor cuando la descarga y verificación hayan terminado. No invocar mientras haya tareas activas: puede cancelarlas y eliminar sus archivos.

Autenticación: encabezado `X-License-Key` en cada petición, incluidas las descargas. No incluir la clave en URLs.

Consulta de saldo: `POST /api/v1/limits/minutes_left/`. No se consulta en esta etapa para evitar llamadas no necesarias.

## 3. Mapeo previsto de canales

Pedido inicial a evaluar:

- `vocals` → Voz.
- `drum` → Batería.
- `bass` → Bajo.
- pista residual `back` → Resto.

La documentación de multistem muestra una salida de tipo `stem` para cada elemento pedido y una salida adicional de tipo `back` (ejemplo de etiqueta `no_multistem`). El mapeo debe basarse en `type` y `label` de la respuesta, no en el orden de los elementos.

**No asumir** que `back` es un cuarto stem facturable. El correo de prueba recibido por i3dNut indica que el residual no se cobra como stem adicional; verificarlo en las pruebas de consumo.

La selección de splitter/modelo y sus valores permitidos deben validarse contra el OpenAPI exacto antes de fijarlos en el adaptador. No codificar un modelo no confirmado.

## 4. Arquitectura de integración

Mantener el proveedor detrás de un adaptador server-side. El Studio no debe conocer credenciales ni endpoints de LALAL.AI; sólo recibe los cuatro recursos privados correspondientes a Voz, Batería, Bajo y Resto.

Flujo propuesto:

1. La Edge Function valida el trabajo existente y su autorización de propietario/PRO.
2. Recupera el audio original desde el bucket privado `ensayos-privado` usando credenciales de servicio sólo en backend.
3. Sube el archivo a LALAL.AI y guarda `source_id` en el registro del trabajo.
4. Inicia multistem con una clave de idempotencia estable y guarda `task_id`.
5. Un proceso backend consulta el estado con backoff y respetando el límite de 30 consultas/minuto por clave.
6. Cuando termina, valida la respuesta y descarga los cuatro archivos (tres stems + residual).
7. Guarda los archivos en almacenamiento privado de SALA, con rutas asociadas al trabajo y sin URLs públicas permanentes.
8. Verifica que los objetos existan, tengan tamaño no nulo y sean descargables; registra formato, bytes, duración y checksum si puede calcularse en backend.
9. Sólo después de confirmar la persistencia privada, elimina el original y resultados del proveedor.
10. El endpoint de estado emite URLs firmadas de corta duración para el Studio; no devuelve la clave del proveedor ni URLs del proveedor al cliente.

La descarga de resultados debe limitar redirecciones y validar el host de destino antes de enviar `X-License-Key`. Nunca reenviar ese encabezado a un host arbitrario devuelto por una respuesta externa.

## 5. Persistencia y estados sugeridos

Reutilizar `sala_separation_jobs` existente y ampliar sólo después de revisar la migración y esquema reales. Campos mínimos a considerar:

- `provider_source_id`
- `provider_task_id`
- `provider_status`
- `provider_started_at`, `provider_completed_at`
- `provider_error_code` (código normalizado, sin secretos ni payload sensible)
- `result_paths` (rutas privadas por canal)
- `result_metadata` (formato, bytes, duración, checksum)
- `estimated_api_minutes`, `actual_api_minutes` si el proveedor devuelve evidencia fiable del consumo.

Estados internos sugeridos: `authorized → uploading → submitted → processing → downloading → completed`; estados terminales `failed` y `cancelled`. Los reintentos deben ser idempotentes y no crear tareas duplicadas.

No asumir que el consumo real puede derivarse con precisión sólo de la duración. Contrastar el saldo antes/después y el detalle disponible del proveedor en la prueba controlada.

## 6. Fallos, reintentos y limpieza

- Error de upload: no iniciar split; registrar fallo y limpiar el origen si se creó.
- Timeout al iniciar: consultar/reconciliar antes de repetir; usar la misma idempotency key sólo según las reglas del proveedor.
- Error de procesamiento: conservar el código normalizado y no marcar completado.
- Error parcial de descarga: no exponer resultados incompletos como un set terminado; reintentar sólo la pista faltante cuando el proveedor permita recuperarla.
- Fallo de Storage: conservar la referencia del proveedor y reintentar descarga antes de borrar en LALAL.AI.
- Limpieza: borrar en proveedor sólo después de persistencia verificada; programar limpieza de trabajos abandonados y objetos huérfanos con un procedimiento idempotente.
- Rate limiting: agrupar task IDs en /check y aplicar backoff; no superar 30 requests/minute.
- Los enlaces de resultados del proveedor caducan del historial tras 24 horas; descargar y persistir antes de ese plazo.

## 7. Seguridad y privacidad

- Secret `LALAL_API_KEY` exclusivamente en Supabase Edge Function LAB.
- No usar service_role en navegador.
- Rutas privadas bajo el control de SALA; autorización de lectura por propietario.
- No registrar headers, claves, URLs firmadas ni contenido del audio.
- Limitar tamaño/duración en el servidor y validar MIME real; los límites comerciales se definirán después de pruebas.
- Documentar retención y borrado del proveedor antes de lanzamiento comercial; la documentación técnica por sí sola no reemplaza el acuerdo comercial/legal.
- No enviar datos personales innecesarios en nombres de archivo.

## 8. Plan de pruebas con los 100 minutos gratuitos

**Etapa sin consumo:** mocks para upload, split, check, descarga, errores, reintentos, idempotencia, almacenamiento y limpieza. Probar el mapeo a los cuatro canales con fixtures locales.

**Etapa real (requiere autorización expresa antes de la primera llamada de procesamiento):**

1. Consultar saldo inicial.
2. Elegir un audio de ensayo autorizado y de duración conocida.
3. Ejecutar una separación multistem controlada.
4. Medir duración total de procesamiento y tiempos por etapa.
5. Descargar y verificar Voz/Batería/Bajo/Resto.
6. Reproducir los cuatro canales en Studio y revisar sincronía, cortes, calidad y comportamiento móvil.
7. Consultar saldo final y calcular consumo observado.
8. Repetir con material representativo distinto sólo si el saldo restante lo permite.
9. Comparar el mismo audio con LoopMastering, registrando calidad, latencia, formato, tamaño y costo.
10. Presentar resultados antes de proponer despliegue o límites para usuarios.

## 9. Decisiones expresamente postergadas

No definir hasta finalizar pruebas:

- duración máxima por tema o ensayo;
- cantidad de separaciones o stems por usuario;
- cuotas Gratis/Pro;
- packs o precio por minutos;
- concurrencia y rate limits comerciales;
- retención comercial de originales y stems.

Los topes técnicos que ya aparecen en código LAB (por ejemplo `MAX_TOPIC_SECONDS`) son guardas heredadas de la implementación y **no constituyen una decisión comercial aprobada**. Revisarlos después de obtener evidencia de calidad, latencia, consumo y costo.

## 10. Criterios de aceptación antes de proponer producción

- Los cuatro canales reproducen audio real, correctamente asignado y sincronizado.
- No hay credenciales ni enlaces privados expuestos.
- Idempotencia y reintentos no duplican trabajos ni consumo evitable.
- Errores recuperables y permanentes quedan diferenciados.
- Los cuatro objetos quedan persistidos en Storage privado antes de limpiar al proveedor.
- Se conoce el consumo observado y la latencia en audios reales.
- Se documenta la comparación con LoopMastering.
- Se presenta el informe al usuario; producción y límites comerciales requieren decisiones posteriores.

## Fuentes

- LALAL.AI API v1 docs: https://www.lalal.ai/api/v1/docs/
- OpenAPI v1: https://www.lalal.ai/api/v1/openapi.json
- Multistem endpoint y ejemplo de salida: https://www.lalal.ai/api/v1/docs/ (sección Stem Separation / Multistem)
- Check endpoint: https://www.lalal.ai/api/v1/docs/ (sección Common / Check)
- Decisiones y restricciones de i3dNut SALA LAB: conversación del 29-12-2026 y documentación existente del repositorio.


## 11. Adaptadores reales aislados — 29-dic-2026

Rama: `feature/lab-lalal-real-adapters` · PR Draft #8 (base: `feature/lab-lalal-circuit`).

Archivos añadidos:
- `lalal_adapter.ts`: implementación HTTP de upload, split multistem, check, descarga y delete explícito.
- `supabase_storage_adapter.ts`: descarga de origen, escritura sin overwrite y verificación de objeto en el bucket privado.
- Tests con `fetch` y cliente Storage simulados; sin llamadas reales.

Controles:
- El adaptador LALAL exige `enabled: true` en su constructor. Sin opt-in explícito falla con `lalal_live_disabled`.
- La clave sólo viaja en `X-License-Key`; nunca se agrega a URL ni a mensajes de error.
- Descargas limitadas a HTTPS y subdominios de `lalal.ai`; las redirecciones se vuelven a validar antes de seguir.
- Storage usa el bucket privado `ensayos-privado`, valida rutas y sube con `upsert: false`.
- Ningún adaptador se importa desde `index.ts`; el handler activo no cambia.

Verificación de entorno LAB (consulta de sólo lectura, 29-dic-2026):
- Proyecto Supabase: `i3dnut-sala-lab`, región `sa-east-1`, estado `ACTIVE_HEALTHY`.
- Bucket `ensayos-privado`: existe y `public=false`.
- Tabla `sala_separation_jobs`: ya contiene campos de proveedor, idempotencia y rutas de resultado necesarios para la siguiente etapa; no se alteró el esquema.

La especificación OpenAPI actual confirma que multistem admite `vocals`, `drum`, `bass` y el splitter `auto`; para dos o más stems usa actualmente Perseus. El proveedor devuelve un track `back` adicional. Cada stem pedido se cobra por separado según documentación; el residual no se debe asumir como stem adicional facturable sin evidencia del saldo/detalle. Fuentes: [OpenAPI v1.1.0](https://www.lalal.ai/api/v1/openapi.json) y [documentación API](https://www.lalal.ai/api/v1/docs/).

Estado: PR #8 Draft, CI en validación. No se ha conectado el adaptador al handler, no se ha cargado ninguna clave, no se desplegó nada, no se ejecutó upload/split/check/delete contra LALAL.AI, no se consumieron minutos ni se hicieron escrituras reales en Storage.
