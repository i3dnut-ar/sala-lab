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
