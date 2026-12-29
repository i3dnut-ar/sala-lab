# SALA PRO — pruebas de autorización de separación (LAB)

Estado: primer corte de autorización/registro. El proveedor no se invoca.

## Casos obligatorios antes de habilitar el adaptador

1. Dispositivo creador + token correcto + código PRO activo + tema del ensayo: create responde 201, registra un único job y devuelve provider_called=false, minutes_charged=0.
2. Repetir la misma solicitud con el mismo idempotency_key: responde 200 y devuelve el mismo job.
3. Dos solicitudes concurrentes con el mismo idempotency_key: queda una sola fila.
4. Mismo idempotency key con otro ensayo o tema: 409 idempotency_key_conflict.
5. Destinatario de link compartido con su propio device_id/token: 403 creator_device_required.
6. Device_id correcto con token incorrecto/no registrado: 403 device_unauthorized.
7. Ensayo Free, código PRO inactivo/vencido o dispositivo no asociado al código: 403.
8. Tema cuyo storage_path no pertenece al ensayo: 404 source_not_in_ensayo.
9. Tema con duración no válida o superior a 9 min + tolerancia: 422.
10. Job de otro dispositivo: status responde 404.
11. Origen no permitido: 403; método distinto de POST: 405.
12. RLS: anon/authenticated no pueden leer ni escribir sala_separation_jobs; service_role sí.

## Límites deliberados de este corte

- No llama a LALAL.AI.
- No sube audio, no firma URLs y no descarga stems.
- No consume ni reserva minutos de proveedor.
- No vende ni acredita packs de minutos.
- estimated_api_minutes es una estimación de duración × 3 stems, no un débito.
- No modifica sala-storage, frontend, Studio, service worker ni producción.
