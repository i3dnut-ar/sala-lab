# i3dNut Separador · Cambios de v2 a v2.1 (informe breve)

**Base:** el código que está hoy en el artefacto (v2), `anterior/index.v2.html`, SHA-256 `d4fef69994f2ffb2c71b4adac751347aeba73e4f32378fde2c2d9473712a6620`.
**Resultado:** `index.html` v2.1 (`i3dSeparador.version = '2.1.0-prototipo'`). Hashes en `MD5SUMS.txt` y `SHA256SUMS.txt`.
**No se publicó nada, no se conectó SALA, no se tocó producción y el artefacto no se modificó:** sigue mostrando la v2.
**Sin dependencias nuevas ni servicios pagos.** Solo cambió `index.html`; `logo.jpg` es el mismo.

## Qué cambió en `index.html`

### 1. Límites de carga (`toBytes`, `readCapped`, `loadStems`, `prepare`)

| Entrada | Antes (v2) | Ahora (v2.1) |
| --- | --- | --- |
| `ArrayBuffer` | Sin límite | Rechaza más de 100 MB y 0 bytes |
| Vista (`Uint8Array`, `DataView`…) | Sin límite; copiaba antes de mirar | Mira `byteLength` **antes** de copiar |
| `Blob`/`File` | Límite por `size` | Igual, más vacío y lectura incompleta |
| URL | `content-length`, y después bajaba **todo** antes de mirar | `content-length` y, además, corta la descarga en cuanto pasa 100 MB; detecta descarga incompleta (menos bytes que los anunciados), corte de red, 404 y vacío |
| Pistas guardadas o importadas | Sin control antes de decodificar | Se controla el tamaño antes de decodificar |

- **100 MB = 104.857.600 bytes**, inclusive. 100 MB exactos entra; un byte más, no.
- Los mensajes dicen qué pista falló y por qué, por ejemplo: "Voz: pesa 100,0 MB: el máximo es 100 MB por pista". Se muestran en pantalla y vuelven en `mensaje`.
- `loadStems` **ya no lanza errores**: siempre devuelve `{ok, mensaje, pistas, sincronia}`.
- **Consistencia:** si algo falla, el tema abierto, sus pistas y su mezcla quedan exactamente como estaban (pruebas F1 a F6).

### 2. Sincronía de las cuatro pistas

- **Modo estricto por defecto:** si una pista pedida falla, no se abre nada (antes se abría con ese canal en silencio). `parcial: true` mantiene el comportamiento anterior. `null` (pista que el proveedor no entrega) no es una falla. La importación de `.i3dnut` también es estricta.
- **Duraciones:** `syncReport` compara las duraciones y las muestras de cada pista. Si alguna difiere en más de **0,1 s** (provisional; cubre el relleno típico de un MP3), avisa en pantalla y en `sincronia().aviso`, **sin recortar ni mover audio**. Con `mismaDuracion: true` se rechaza.
- **Inicio:** se informa `inicioAudible` de cada pista (primer sample por encima de −60 dBFS), **solo como dato**: cada instrumento entra cuando entra, así que no se usa para decidir nada. Si las duraciones difieren, el aviso aclara que la diferencia puede estar al principio o al final.
- **Arranque verificable:** `start()` guarda en `sincronia().ultimoArranque` el instante común y la posición de cada fuente. Las pruebas comprueban que son iguales en Play, reanudar, búsquedas con la barra y con teclado, y Play después de Stop.
- **Falla durante la reproducción:** si una fuente termina antes de su final sin que la hayamos detenido, se **pausa todo**, la pista queda en `error` y marcada en la consola, y se avisa. Con ▶ se sigue sin esa pista, con las demás alineadas.
- **Interrupción del audio del dispositivo:** si el `AudioContext` deja de estar en `running` mientras suena (por ejemplo, una llamada en iOS), se pausa todo en la posición correcta y se avisa. Era el pendiente n.º 5 de la v2.

### 3. Otros cambios chicos, necesarios para lo anterior

- El aviso (`#toast`) dura según el largo del texto: entre 2,6 y 9 s.
- El mensaje "Probá con MP3 o WAV" aparece solo en errores de formato, no en los de tamaño o descarga.
- Un canal con `error` se marca también fuera del modo de pistas (solo pasa si falla en vivo).
- `window.i3dSeparador` suma `sincronia()` y `_prueba` (`cortarPista`, `suspenderAudio`). **`_prueba` es solo para las pruebas automáticas**; conviene sacarlo o esconderlo al integrar en SALA.

## Lo que no cambió

Diseño visual (comparación de capturas v2 contra v2.1: sin diferencias propias), mixer, EQ, faders, paneo, Mute/Solo, Tocá vos, memorias A a D, guardado en IndexedDB y transporte. Las 34 pruebas de regresión de la v2 siguen aprobadas. La única que se adaptó es la 12c, que ahora pide `parcial: true`, porque el modo por defecto cambió a estricto.

## Pruebas agregadas

`pruebas/tests-v21.mjs` (34 casos) y `pruebas/servidor_pruebas.py` (servidor local que manda archivos sin `Content-Length` o cortados a la mitad). `gen.py --grandes` genera los WAV de 100 MB exactos y de 100 MB + 1 byte. Esos dos no van en el ZIP: son 200 MB.
