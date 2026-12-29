# SALA LAB — control de concurrencia de trabajos

## Objetivo
Evitar que dos workers procesen simultáneamente el mismo trabajo de `sala_separation_jobs` mediante un lease atómico en Postgres.

## Contrato
- `sala_claim_separation_job(job_id, lease_token, lease_seconds)`: adquiere si no existe lease, venció o pertenece al mismo token. Cero filas significa que otro worker lo posee.
- `sala_renew_separation_job_lease(...)`: extiende sólo un lease vigente del mismo token.
- `sala_release_separation_job_lease(...)`: libera sólo si coincide el token.
- Duración permitida: 15–900 segundos; default 120.
- `lease_attempts` incrementa al adquirir con un token nuevo, no al renovar.
- RPCs disponibles sólo para `service_role`; nunca desde frontend.

## Recuperación
Si el worker cae, el lease vence y otro puede reclamar. El orquestador debe continuar desde los checkpoints guardados en `provider_source_id`, `provider_task_ids`, `result_paths` y `status`.

## Límite
El lease evita concurrencia simultánea, pero no garantiza exactly-once ante un crash entre una llamada externa y la persistencia de su respuesta. No repetir upload/start a ciegas; persistir cada checkpoint y usar idempotencia del proveedor cuando esté disponible.

Migración propuesta en LAB; no aplicada a Supabase. Sin secretos, llamadas a LALAL.AI, consumo de minutos ni despliegue.

## Integración en el worker (29-dic-2026)
- `runLeasedSeparationWorker` reclama el trabajo antes de ejecutar el pipeline; si el claim devuelve cero filas, retorna `busy` y no toca el proveedor.
- Cada worker genera un token UUID propio y renueva el lease periódicamente (por defecto cada un tercio de la duración).
- El pipeline comprueba la propiedad del lease antes de upload, start, polling, descarga, escritura/verificación de Storage y limpieza del proveedor.
- Si falla una renovación o el token deja de ser válido, el worker detiene los pasos siguientes y libera únicamente con su token en `finally`.
- Las pruebas cubren exclusión de un segundo worker, claim/release, UUID inválido y pérdida del lease.
- Límite: una llamada externa que ya estaba en curso no puede deshacerse al perder el lease; el worker bloquea cualquier etapa posterior. El timeout de adaptadores debe permanecer menor que la duración del lease y el heartbeat debe ejecutarse con margen.
- Esta integración es una entrada de worker aislada; no se conecta al handler público ni se ejecuta automáticamente. La migración sigue sin aplicar y el proveedor real continúa deshabilitado.


## Handler interno del worker (29-dic-2026)
- La ejecución se separa en una Edge Function interna `sala-separation-worker`; no se agrega una acción de procesamiento al endpoint público usado por la app.
- La función requiere el bearer exacto de `SUPABASE_SERVICE_ROLE_KEY`, rechaza peticiones con Origin de navegador y no tiene CORS público. La clave nunca debe estar en el frontend.
- La ejecución real permanece bloqueada salvo que `SALA_LALAL_LIVE_ENABLED=true` y exista `LALAL_AI_LICENSE_KEY` en secretos de Supabase LAB. No configurar esas variables para esta PR ni ejecutar la función.
- El worker sólo acepta jobs nuevos en estado `authorized`, del bucket privado `ensayos-privado`, sin checkpoints previos. Los jobs parcialmente procesados requieren recuperación explícita; no repite upload/start a ciegas.
- El pipeline guarda checkpoints de source/task IDs y mapea sus estados a los estados permitidos en `sala_separation_jobs`. Al terminar, registra las cuatro rutas privadas y el estado final.
- La PR integra código y pruebas con adaptadores falsos. No se despliega, no se carga ningún secreto, no se invoca LALAL.AI y no se consumen minutos.
