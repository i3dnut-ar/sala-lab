# SALA LAB — circuito de separación simulado

Este módulo implementa la orquestación completa detrás de puertos inyectables. Incluye subida, inicio de tarea, polling, mapeo de stems, descarga, persistencia privada verificada y limpieza posterior del proveedor.

## Seguridad de esta fase

- El módulo no se importa desde `sala-separation/index.ts` ni desde el frontend.
- No contiene una clave ni hace llamadas HTTP.
- Las pruebas usan proveedor y Storage falsos, con bytes sintéticos.
- No genera stems ni audio real.
- No consume minutos.
- No ejecuta SQL ni modifica Supabase.
- No define límites comerciales.
- Si falla una descarga o la persistencia, conserva el origen del proveedor para permitir recuperación.

## Contrato de canales

- `vocals` → Voz
- `drum` → Batería
- `bass` → Bajo
- exactamente una pista `type=back` → Resto

La asignación se hace por `type` y `label`, nunca por el orden de respuesta.

## Pruebas

Ejecutar:

```sh
deno check --no-lock supabase/functions/sala-separation/pipeline.ts
deno test --no-lock supabase/functions/sala-separation/pipeline_test.ts
```

La conexión del adaptador HTTP real y de Supabase Storage queda como siguiente paso separado; la primera llamada de separación a LALAL.AI requiere autorización expresa para consumir los minutos gratuitos.
