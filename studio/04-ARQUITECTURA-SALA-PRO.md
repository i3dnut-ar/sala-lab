# i3dNut Separador · Arquitectura propuesta para integrar con i3dNut SALA PRO

**Estado:** solo diseño. **No se implementó nada:** no se crearon tablas, funciones, buckets ni claves, y no se llamó a ningún proveedor. Todo lo que sigue necesita tu autorización, etapa por etapa, antes de tocar Supabase o SALA.

## 1. Flujo

```
 Celular (SALA PWA + Separador)               Supabase (proyecto "i3dnut sala")                Proveedor
 ─────────────────────────────                ───────────────────────────────────               ─────────
 1. Elige un tema de SALA
 2. POST separar-crear  ───────────────────▶  Edge Function: valida sesión (JWT),
    {origen}                                  Pro activo y crédito disponible.
                                              Crea fila "separaciones" (estado creado),
                                              RESERVA 1 crédito (función SQL atómica).
                                              Devuelve job_id y URL firmada de subida
 3. Sube el audio a la URL firmada ────────▶  Storage privado "separador-origen"
                                              {user_id}/{job_id}/original.ext
 4. POST separar-iniciar {job_id} ─────────▶  Edge Function: verifica dueño, que el
                                              archivo exista, tamaño y duración.
                                              Pide al adaptador del proveedor ────────────▶  Sube y separa
                                              estado = procesando                             (asíncrono)
 5. Consulta separar-estado {job_id}          Webhook del proveedor o sondeo con  ◀────────  Pistas listas
    cada 3–5 s (o Realtime)                   pg_cron + pg_net: descarga las pistas,
                                              las guarda en "separador-pistas",
                                              estado = listo y CONSUME el crédito.
                                              Si falla: estado = error y DEVUELVE el crédito
 6. separar-estado devuelve ◀──────────────   URLs firmadas de lectura (10 min),
    {estado, pistas}                          una por canal disponible
 7. i3dSeparador.loadStems(urls, {name, id: job_id})
    → guarda las 4 pistas en IndexedDB (kind "stems")
    → reproduce sincronizado
```

Los pasos 2 y 4 pueden ser una sola llamada si la subida se hace antes. Están separados para que el crédito se reserve **antes** de subir megas, y para poder limpiar las subidas abandonadas.

## 2. Reglas que no se negocian

1. **La clave del proveedor** vive solo en los secretos de las Edge Functions (o en Vault). Nunca en el navegador, en el repositorio de SALA ni en una tabla que el cliente pueda leer.
2. **`service_role`** solo dentro de Edge Functions. El cliente usa la clave anónima y su JWT.
3. **Créditos, permisos Pro, precio y duración se deciden en el servidor.** El cliente manda solo el `job_id` y el origen. Nunca manda "tengo créditos", "soy Pro", la duración ni el precio.
4. **Storage separado:** dos buckets privados nuevos (`separador-origen` y `separador-pistas`), aparte del bucket `ensayos` de SALA, con su subida anónima limitada, y de cualquier recurso público o del panel administrador. Sin políticas de lectura pública ni de listado para el cliente: se accede solo con URLs firmadas de vida corta que emite el servidor.
5. **Rutas con dueño:** `{user_id}/{job_id}/…`. Las Edge Functions verifican que `separaciones.user_id = auth.uid()` antes de firmar cualquier URL.
6. **Idempotencia:** reservar, consumir y devolver un crédito se hace con una función SQL `SECURITY DEFINER` que no ejecutan `anon` ni `authenticated`, usando el `job_id` como clave única en el libro de créditos. Si el webhook llega dos veces, cobra una sola.
7. **El proveedor se puede cambiar** sin tocar la consola: la consola solo conoce `loadStems({voz, bateria, bajo, resto})`.

## 3. Contrato entre el Separador y el backend

### 3.1 Del lado del cliente (ya implementado en la v2)

```js
// Cada pista: URL firmada, ArrayBuffer, Blob/File, o null si el proveedor no la entrega
const r = await window.i3dSeparador.loadStems(
  { voz: urlVoz, bateria: urlBat, bajo: urlBajo, resto: urlResto /* o null */ },
  { name: 'Mi tema.mp3', id: 'sep_<job_id>' }   // id estable: si se vuelve a cargar, reemplaza al guardado
);
// r = { ok: true|false, pistas: [{canal:'Voz', estado:'ok'|'empty'|'error'|'loading', duracion: 245.1, error:''}, …] }
```

- Las descargas usan `fetch(url, {credentials:'omit'})`; no se mandan cookies.
- (v2.2) Tiempo máximo por descarga de 60 s por defecto (`timeoutMs`), contando conexión y descarga. `cancelarCarga()` cancela a mano, y una carga nueva cancela la pendiente. Las URL firmadas tienen que durar más que ese tiempo.
- Tope de 100 MB (104.857.600 bytes) por pista (`LIM.file`), en todas las entradas y antes de decodificar. (v2.1) Con URL se mira `content-length` y además la descarga se corta en cuanto pasa el límite; si llegan menos bytes que los anunciados, es "descarga incompleta".
- (v2.1) Por defecto, si una pista pedida falla (descarga, tamaño o formato), **no se abre nada**, se informa cuál y por qué, y el tema anterior queda abierto. Con `parcial: true` se abre igual con ese canal en silencio y marcado. `null` (pista que el proveedor no entrega) no es una falla.
- (v2.1) Si las duraciones difieren en más de 0,1 s, se avisa y no se recorta nada; con `mismaDuracion: true` se rechaza. El resultado incluye `sincronia` con la duración, las muestras y la diferencia de cada pista.
- Las pistas se guardan en IndexedDB como tema `stems`: no hay que volver a bajarlas, y el URL firmado puede vencer sin problema.
- **Pendiente para integrar:** mostrar el progreso real del paso 5 en lugar de `fakeSplit` (por ejemplo `i3dSeparador.progreso(estado, porcentaje)`), y que SALA abra el Separador con el `job_id`.

### 3.2 Edge Functions (propuesta)

| Función | Entrada | Salida | Verifica |
| --- | --- | --- | --- |
| `separar-crear` | JWT; `{ origen: { tipo: 'subida' } }` o `{ origen: { tipo: 'ensayo', path } }` | `{ job_id, subida: { url, token, path } }` | Usuario Pro activo, crédito disponible, una sola separación activa por usuario, límite diario |
| `separar-iniciar` | JWT; `{ job_id }` | `{ estado: 'procesando' }` | Dueño, archivo presente, tamaño ≤ tope, duración ≤ tope (medida en el servidor o informada por el proveedor), estado `creado` |
| `separar-estado` | JWT; `{ job_id }` | `{ estado, progreso, error, pistas: [{ canal, url, vence, formato, bytes }] }` | Dueño. Firma URLs de 10 min solo si `estado = listo` |
| `separar-webhook` | Llamada del proveedor | 200 | Firma o secreto del webhook; `proveedor_job_id` existente. Si el proveedor no tiene webhook, la misma lógica corre por sondeo con `pg_cron` y `pg_net` |
| `separar-limpieza` (`pg_cron` diario) | — | — | Borra originales después de procesar, pistas vencidas (por ejemplo, a los 30 días) y trabajos abandonados; devuelve créditos reservados de los que vencieron |

### 3.3 Datos (borrador, no aplicado)

```sql
create type sep_estado as enum ('creado','subido','procesando','listo','error','vencido');

create table separaciones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  estado sep_estado not null default 'creado',
  proveedor text not null,              -- 'lalal', 'musicai', …
  proveedor_job_id text,
  origen_path text,                     -- separador-origen/{user_id}/{id}/original.ext
  duracion_s numeric,                   -- medida o informada en el servidor
  pistas jsonb,                         -- {voz:'path', bateria:'path', bajo:'path', resto:null}
  costo_usd numeric,                    -- lo que cobró el proveedor (para el control de costos)
  error text,
  creado timestamptz not null default now(),
  vence timestamptz
);
alter table separaciones enable row level security;
create policy sep_ver_propias on separaciones for select using (user_id = auth.uid());
-- sin insert, update ni delete para el cliente: solo Edge Functions con service_role

create table creditos_mov (            -- libro contable: el saldo es la suma
  id bigint generated always as identity primary key,
  user_id uuid not null,
  delta int not null,                   -- +n compra o regalo, −1 reserva, +1 devolución
  motivo text not null,                 -- 'regalo_pro','pack_4','reserva','devolucion'
  ref text not null,                    -- job_id o id de pago
  creado timestamptz not null default now(),
  unique (motivo, ref)                  -- idempotencia
);
alter table creditos_mov enable row level security;
create policy cred_ver_propios on creditos_mov for select using (user_id = auth.uid());
```

Las compras de packs entran por el webhook de Mercado Pago que ya existe en SALA: mismo criterio de la auditoría, validando el pago con la API de MP y sumando créditos solo si el ítem y el monto coinciden con un pack.

## 4. Adaptador de proveedor

Cada proveedor se implementa en la Edge Function como un módulo con la misma forma:

```ts
interface Separador {
  iniciar(origenUrlFirmada: string, pedido: ('voz'|'bateria'|'bajo'|'resto')[]): Promise<{ jobId: string }>;
  consultar(jobId: string): Promise<{ estado: 'cola'|'procesando'|'listo'|'error'; progreso?: number;
                                     salidas?: { etiqueta: string; url: string }[]; error?: string }>;
  mapear(salidas: { etiqueta: string; url: string }[]): { voz?: string; bateria?: string; bajo?: string; resto?: string };
}
```

Cambiar de proveedor es escribir otro módulo con esa forma. La consola no se entera.

### LALAL.AI (candidato)

Lo que dice la documentación pública:
- La API es asíncrona: se sube el archivo, se pide la separación y se consulta el estado (`/check/`), que devuelve URLs firmadas de descarga.
- La separación de **una** pista devuelve dos archivos: la pista (`stem`) y "todo lo demás" (`back`, por ejemplo `no_vocals`).
- La API v1 anuncia **multistem**: varias pistas en un solo pedido.
- La autenticación es con la clave de licencia en un encabezado.

Mapeo posible a los 4 canales:

| Canal | Pedido |
| --- | --- |
| Voz | `vocals` |
| Batería | `drum` |
| Bajo | `bass` |
| Resto | **A confirmar.** Si multistem devuelve el residuo de todo lo que no se pidió, es ese archivo. Si no, habría que encadenar separaciones (por ejemplo, separar `bass` del `back` de `drum`), con más minutos cobrados y más pérdida de calidad. Si el proveedor no lo da, `resto: null` y la consola lo muestra como canal sin pista |

Puntos que hay que confirmar con LALAL.AI **antes** de crear una clave o comprar minutos:
1. Si existe un residuo "Resto" en multistem, y con qué etiqueta.
2. Cómo se factura cada combinación: por minuto de audio de origen o por pista, y si `back` cobra aparte.
3. Formatos de salida (WAV, MP3, FLAC), frecuencia de muestreo, y duración y tamaño máximos de entrada.
4. Latencia típica por minuto de audio y trabajos simultáneos permitidos.
5. Webhook o solo sondeo.
6. Privacidad: cuánto tiempo guardan los archivos, si los usan para entrenar, si se pueden borrar por API, y dónde se procesan.
7. Condiciones comerciales escritas para revender la función dentro de SALA PRO sin cuentas individuales (la respuesta favorable que tenés conviene tenerla firmada).

## 5. Formato de las pistas para el celular

Conviene que el servidor entregue al celular **AAC (M4A) o MP3 de 192–256 kbps**, aunque el proveedor devuelva WAV: un WAV estéreo de 5 min pesa ~50 MB por pista (200 MB las cuatro), y un MP3 de 256 kbps, ~9,6 MB. Pero convertir en una Edge Function no es trivial (no tiene ffmpeg): primero hay que ver si el proveedor entrega MP3 directamente. Ver `05-ALTERNATIVAS-AUDIO-MOVIL.md` para el uso de memoria una vez decodificadas.

## 6. Etapas sugeridas (cada una con tu autorización)

1. Confirmar con LALAL.AI los puntos de la sección 4, por escrito.
2. Terminar la Etapa 1 de seguridad de SALA que ya está en curso (filtro de `mp-webhook` y limpieza diaria).
3. Crear tablas, funciones SQL y buckets en un **proyecto de prueba** de Supabase (no en "i3dnut sala").
4. Edge Functions con un **proveedor falso** que devuelve las 4 pistas de prueba (`pruebas/archivos`): todo el circuito sin gastar.
5. Adaptador LALAL.AI con una clave de prueba y un tope de gasto.
6. Integración en SALA PRO (navegación, service worker, progreso real) y migración a producción.
