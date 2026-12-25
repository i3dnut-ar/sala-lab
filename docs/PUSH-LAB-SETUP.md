# SALA LAB — configuración de notificaciones Push

Estado: implementación en rama aislada; no desplegar a producción.

## Requisitos

Configurar en Supabase Dashboard del proyecto LAB `vajuymdinxiykycvmvmy` → Edge Functions → Secrets:

- `VAPID_PUBLIC_KEY`: clave pública VAPID en formato base64url.
- `VAPID_PRIVATE_KEY`: clave privada VAPID correspondiente. No subirla a Git.
- `VAPID_SUBJECT`: URI de contacto, por ejemplo `mailto:soporte@i3dnut.com.ar` sólo si esa casilla existe y está operativa.

Generar el par con una implementación Web Push/VAPID confiable. Mantener la privada sólo en el gestor de secretos de Supabase. La pública se entrega al navegador mediante la acción `push_config`.

## Secuencia de activación

1. Configurar los tres secretos en el proyecto LAB, nunca en producción.
2. Publicar el frontend de esta rama en el entorno de prueba de LAB (no usar la URL de producción).
3. Instalar/abrir SALA como PWA en el dispositivo que creó el ensayo.
4. Pulsar “Activar aviso de vencimiento” y conceder permiso.
5. Confirmar que `sala_push_subscriptions` contiene el `device_id` y endpoint del dispositivo.
6. Crear un ensayo sintético de prueba con vencimiento dentro de la ventana de aviso y verificar la entrega. No adelantar ni cambiar ensayos reales.
7. Verificar que un dispositivo que sólo abre un enlace compartido no queda suscripto ni recibe avisos.
8. Verificar renovación/reactivación y que los avisos obsoletos se omitan.
9. Implementar y probar aviso in-app; todavía no forma parte de esta entrega.

## Seguridad y limitaciones conocidas

- No registrar la suscripción de un destinatario de link como propietario del ensayo.
- Las tablas nuevas deben seguir accesibles sólo por `service_role`.
- No exponer `VAPID_PRIVATE_KEY` en frontend, GitHub, logs ni Notion.
- El cron actual ejecuta cleanup cada 15 minutos. La notificación se procesa en esa ejecución.
- Revisar reintentos/idempotencia y errores 404/410 de endpoints Push.
- El código actual no demuestra todavía el flujo de notificación in-app ni una prueba de entrega real.
- No hacer merge ni desplegar a producción sin revisión y autorización explícita.
