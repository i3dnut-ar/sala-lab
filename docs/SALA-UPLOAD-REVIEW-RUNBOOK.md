# SALA LAB — Runbook de revisión de uploads ambiguos

Estado: implementación en PR Draft #14. No desplegado.

## Objetivo

Resolver un trabajo en estado `upload_review` sin repetir un upload de resultado incierto ni exponer credenciales privilegiadas en el navegador.

## Autenticación y autorización

- La pantalla `/admin/recovery.html` inicia sesión mediante Supabase Auth.
- La Edge Function `sala-separation-review-admin` exige un JWT de usuario válido (`auth: "user"`).
- Además valida el UUID autenticado contra la variable server-side `SALA_REVIEW_ADMIN_USER_IDS`, una lista separada por comas.
- El identificador del operador se toma del claim verificado `ctx.userClaims.id`; el cliente no puede elegirlo.
- El navegador utiliza únicamente la publishable key de LAB. La secret/service-role key nunca se envía al cliente.
- Antes de desplegar, verificar en Supabase Settings → JWT Keys que el proyecto use firma asimétrica compatible con `auth: "user"`. Si el proyecto usa el JWT secret legacy HS256, detener el despliegue y revisar la estrategia de autenticación.

## Configuración pendiente para habilitar la pantalla

1. Crear o identificar una cuenta Supabase Auth dedicada al operador administrativo de LAB.
2. Obtener su UUID de usuario desde Authentication → Users.
3. Configurar en Edge Functions → Secrets la variable `SALA_REVIEW_ADMIN_USER_IDS` con ese UUID (o una lista de UUID autorizados).
4. Aplicar la migración de reconciliación solo en LAB.
5. Desplegar `sala-separation-review-admin` en LAB.
6. Publicar la página estática de administración junto con el resto del sitio LAB.

No guardar claves en `config.js`, HTML, repositorio, localStorage ni parámetros URL.

## Operación

1. Abrir `/admin/recovery.html` e iniciar sesión con el usuario autorizado.
2. Actualizar la cola y abrir el trabajo que está en revisión.
3. Revisar el ID del job, ensayo, ruta, hora de upload, lease y SHA-256.
4. Consultar la cuenta de LALAL.AI o soporte del proveedor con la evidencia disponible. El SHA-256 es una huella local; no es un endpoint de búsqueda documentado por el proveedor.
5. Si se obtiene un `source_id` inequívocamente asociado al archivo, seleccionar “Encontré el source_id”, cargarlo, adjuntar referencia de evidencia y explicar la verificación. Esto continúa desde `uploaded` sin repetir el upload.
6. Solo si LALAL.AI confirma positivamente que no recibió el archivo, seleccionar “Proveedor confirmó que no recibió el archivo”, adjuntar referencia verificable y marcar la confirmación explícita. La base exige que no exista un lease activo (si hay token, su expiración debe ser anterior al momento de resolución) y que hayan transcurrido al menos 15 minutos desde que el job entró en revisión. Además, la solicitud debe incluir una referencia de evidencia no vacía y la confirmación explícita del operador; ambos datos quedan registrados en la auditoría. La referencia debe permitir localizar la confirmación positiva de LALAL.AI.
7. Si no se puede determinar el resultado, no resolver. Mantener el trabajo en revisión y escalar al proveedor.

## Respuestas y controles

- `cooldown_not_elapsed`: esperar al menos 15 minutos desde que el trabajo entró en revisión; no adelantar el reloj manualmente.
- `explicit_provider_confirmation_required`: la resolución de reintento exige la frase de confirmación explícita en pantalla.
- `provider_evidence_reference_required`: falta una referencia no vacía o la constancia de confirmación positiva del proveedor.
- `resolution_rejected`: revisar evidencia y estado del trabajo; no intentar modificar la base manualmente.
- `job_not_in_review_or_already_resolved`: el trabajo ya cambió de estado o fue resuelto por otro operador; actualizar la cola.

## Auditoría

Cada resolución registra UUID del operador, tipo de resolución, referencia de evidencia, nota, upload_attempt_id y SHA-256. No incluir audio, tokens, claves, headers ni datos de sesión en notas o logs.

## Guardrails

- Solo proyecto Supabase LAB.
- No habilitar `SALA_WORKER_DISPATCH_ENABLED` ni `SALA_LALAL_LIVE_ENABLED` como parte de este despliegue.
- No programar Cron ni desplegar el worker/reaper real por esta tarea.
- No consumir minutos de LALAL.AI durante la validación del panel.
- No mergear PR #14 ni desplegar producción sin revisión y autorización específicas.
