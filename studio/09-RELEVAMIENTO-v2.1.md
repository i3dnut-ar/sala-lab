# i3dNut Separador · Relevamiento de la v2.1 antes de los cambios de la v2.2

Hecho sobre `anterior/index.v2.1.html` (SHA-256 `6a3e14f35530acdc11337c5e785ed5f91a4006846061b4339ebe9ff54d74203b`), **antes de modificar código**. Describe cómo funcionaba la v2.1 y qué problemas se encontraron. Los cambios están en `07-CAMBIOS-v2.2.md`.

## 1. Carga

| Entrada | Recorrido en v2.1 |
| --- | --- |
| "Cargar tema" (`#file`) | Control de tamaño (`LIM.file`) → `f.arrayBuffer()` → tema `file` con `bytes` → `openTema` → `prepare` → `decode(bytes.slice(0))` (copia completa) → guarda **el tema entero, con el audio**, en el store `temas` |
| `loadStems()` | `toBytes()` de las 4 a la vez. URL: `fetch` **sin tiempo máximo**, `content-length` y lectura en trozos con tope de 100 MB, y después **se juntaban todos los trozos en otra copia** (pico ×2). Vista: siempre `buffer.slice()`, aunque ocupara todo el buffer → `openTema` → `prepare` decodificaba **las 4 pistas al mismo tiempo**, cada una sobre una copia |
| Importar `.i3dnut` | `f.text()` → `JSON.parse` → `unb64` (copia) → igual que arriba |
| Mis temas | `getT()` leía de la base **el tema completo con su audio** → `prepare` decodificaba otra copia |

**Turnos:** `openTema` tenía un contador `OPEN` para descartar el resultado de una apertura vieja, pero **solo en la etapa de decodificación**. Una descarga de `loadStems` en curso no se cancelaba si llegaba otra carga: seguía bajando y, al terminar, pedía su propio turno y podía **pisar** a una carga posterior.

## 2. Reproducción y sincronía

- Un solo `AudioContext` (`ensure()`), creado en el primer gesto. No se duplica.
- `start(at)`: una `AudioBufferSourceNode` por pista, todas con `start(cuando, posición)` y el mismo `cuando` (`ac.currentTime + 0,05`). `ARR` registra el arranque.
- `halt()`: `stop()` y `disconnect()` de cada fuente (y de su filtro de simulación); `srcs = []`. No quedaban fuentes conectadas después de parar.
- Falla en vivo: `onended` antes del final → `trackFail()`: pausa todo y marca la pista.
- Interrupción: `ac.onstatechange` → pausa si el contexto deja de estar en `running`.
- Duraciones: `syncReport()` con tolerancia de 0,1 s; las opciones `parcial` y `mismaDuracion`.
- **Ganchos de prueba en producción:** `i3dSeparador._prueba.cortarPista(i)` y `_prueba.suspenderAudio()`, más la marca `s._i` en cada fuente, que usaba solo `cortarPista`.

## 3. Persistencia

- IndexedDB `i3d-separador` **versión 1**, un solo store `temas`, con el audio adentro de cada registro.
- Guardado con temporizador de 500 ms (`scheduleSave`/`flushSave`) y una fila de escrituras (`saveQ`): **cada guardado de mezcla reescribía el registro entero, audio incluido**, mientras el tema siguiera en memoria con su audio.
- Respaldo `localStorage['i3d-pend']` con la sesión sin audio al salir de la página.
- Lista de Mis temas con cursor, que de todos modos **leía el audio de cada tema** para mostrar el nombre.

## 4. Memoria: hallazgos

| # | Hallazgo | Impacto |
| --- | --- | --- |
| M1 | **El archivo comprimido quedaba en memoria** todo el tiempo que el tema estaba abierto (`CUR.bytes` o `CUR.stems[i].bytes`), además del audio decodificado | Con 4 pistas WAV de 5 min, ~200 MB extra. Medido en Chromium: 30 MB de más por cada tema de 30 MB (prueba 18) |
| M2 | Copia completa para decodificar (`bytes.slice(0)`), también para temas leídos de la base, cuyo original ya no hacía falta | Pico de +1 archivo por pista |
| M3 | **Las 4 pistas se decodificaban al mismo tiempo** | Pico de 4 copias más 4 decodificaciones en curso |
| M4 | Descarga sin `Content-Length`: trozos más una copia final (pico ×2) | Pico de hasta +100 MB por pista |
| M5 | Con `Content-Length` también se juntaban trozos y se copiaba (×2), cuando se podía escribir en un solo bloque | Ídem |
| M6 | Vista (`Uint8Array`) que ocupa todo su buffer: se copiaba igual | +1 copia |
| M7 | Cada guardado de mezcla reescribía el audio en IndexedDB | Trabajo y memoria en cada movimiento de fader (cada 500 ms) |
| M8 | Borrar el tema abierto dejaba el audio cargado y sonando | Memoria retenida sin tema |
| M9 | Errores de memoria (`RangeError` al reservar) se mostraban como "formato no reconocido" | Mensaje confuso |
| — | Fuentes después de Stop | **Sin problema:** `halt()` ya las desconectaba |
| — | `AudioContext` duplicados | **Sin problema:** hay uno solo. Los `OfflineAudioContext` de la demo se descartan al terminar de renderizar |
| — | Decodificaciones duplicadas | Abrir desde Mis temas el tema que ya está abierto no vuelve a decodificar. La demo se vuelve a sintetizar cada vez que se abre (4 pistas mono de 19 s, unos 7 MB); se dejó así |

## 5. Descargas: hallazgos

| # | Hallazgo |
| --- | --- |
| D1 | Sin tiempo máximo: un servidor que no responde deja la carga pendiente para siempre |
| D2 | Sin forma de cancelar una carga |
| D3 | Una carga vieja podía terminar después de una nueva y pisarla (ver turnos, punto 1) |
| D4 | Con una respuesta comprimida (gzip), el `Content-Length` es el tamaño comprimido y llegan más bytes que los anunciados. La v2.1 contaba bien el límite, pero después comparaba lo recibido con `Content-Length` y **rechazaba como "descarga incompleta" una descarga válida** |
