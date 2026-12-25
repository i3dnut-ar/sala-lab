# i3dNut Separador · Auditoría de los hallazgos A a G

**Fecha:** 23/12/2026
**Código auditado:** `index.html` v1 (MD5 `5af94baafe23eaadbb4859b73c22156d`), conservado sin cambios como `anterior/index.v1.html`.
**Método:** primero se leyó el script completo. Después se reprodujo cada hallazgo, en lo posible con una prueba automática sobre la v1 en Chromium sin interfaz (`pruebas/tests-v1.mjs`). Recién entonces se corrigió en la v2.

## Severidad

| Nivel | Criterio |
| --- | --- |
| **Alta** | Se pierden o se corrompen datos del usuario, o la app queda en un estado inválido |
| **Media** | La función anda mal en casos reales o en navegadores que se declararon compatibles |
| **Baja** | Consumo innecesario, accesibilidad, código obsoleto o casos raros |

## Resumen

| # | Hallazgo | ¿Se confirmó? | Severidad | Evidencia | Estado en v2 |
| --- | --- | --- | --- | --- | --- |
| A1 | Al cambiar de tema antes de los 500 ms se pierde el último cambio | **Sí** | Alta | Prueba A-v1: Voz bajada a 0,68 y demo abierta enseguida; tras recargar, el tema guardó 0,78 | Corregido |
| A2 | Al recargar o cerrar antes de los 500 ms se pierde el último cambio | **Sí** (también en v2 con la primera corrección) | Alta | Prueba 6b falló en v2 hasta que se agregó el respaldo en `localStorage` | Corregido |
| A3 | Errores de escritura en IndexedDB silenciosos (cuota llena incluida) | Sí, por lectura de código: `tx()` resolvía `null` y nadie lo miraba | Media | Código | Corregido (aviso). Probarlo de verdad con cuota llena: pendiente |
| A4 | Escritura duplicada al abrir un tema (`dbPut` + el `scheduleSave` de `apply`) | Sí, por lectura de código | Baja | Código | Corregido |
| A5 | Compartir el tema abierto mandaba la copia de la base, sin los últimos cambios | Sí, por lectura de código: `getT()` devuelve otro objeto que `CUR` | Media | Código | Corregido |
| B1 | `findLastIndex` (Safari 15.4+): sin él no se ve el LED de pico retenido | **Sí** | Media | Prueba B-v1: sin `findLastIndex`, 0 de 5 canales muestran el pico | Corregido |
| B2 | `light-dark()` de CSS (Safari 17.5+): en Safari anterior se pierden los colores de fondo, tinta y bordes | Sí, por lectura de código (12 usos) | Media | Código | Corregido con `@supports` |
| B3 | `overflow-x:clip` (Safari 16+) y `dvh` (Safari 15.4+) | Sí, por lectura de código | Baja | Código | Respaldo agregado |
| B4 | El informe v1 declaraba "Safari 15 o posterior" sin haberlo probado | Sí | Media (documentación) | Informe v1 | Corregido: ahora no se declara ninguna versión de Safari como probada |
| C1 | El importador aceptaba valores inválidos y los guardaba | **Sí** | Alta | Prueba C-v1: sesión con Voz `"x"` importada, guardada así en la base y mostrada como +10 dB | Corregido |
| C2 | El importador no validaba versión, cantidad de canales, rangos ni base64; tampoco tenía tope de tamaño | Sí, por lectura de código | Alta | Código | Corregido (10 casos probados) |
| C3 | Una importación fallida podía dejar `CUR = null` y la consola a medias | Sí, por lectura de código: `openTema` ponía `CUR = null` antes de decodificar | Alta | Código | Corregido: primero se prepara todo y recién después se cambia |
| C4 | Se mostraba "Sesión importada" antes de saber si el audio se podía leer | Sí, por lectura de código | Baja | Código | Corregido |
| C5 | "Pegar código" sin validar y borrando las memorias del tema | Sí, por lectura de código | Media | Código | Corregido |
| D1 | `MEMDB` guardaba en RAM una copia de cada tema abierto, con su audio, aunque hubiera IndexedDB | Sí, por lectura de código | Media | Código | Corregido |
| D2 | La lista de Mis temas leía todos los temas con su audio a la vez (`getAll`) | Sí, por lectura de código | Media | Código | Mejorado (cursor). Ver límites |
| D3 | Consumo con 4 pistas reales | Calculado, no medido en un celular | Media | Ver `05-ALTERNATIVAS-AUDIO-MOVIL.md` | Límites provisionales; decisión pendiente |
| E1 | `requestAnimationFrame` corría siempre, aun sin audio | Sí | Baja | Código | Corregido: corre mientras suena o mientras caen LEDs y agujas |
| F1 | Sin `aria-valuenow`, `aria-valuemin`, `aria-valuemax` ni `aria-valuetext` | Sí | Baja | Código | Corregido |
| F2 | Barra de posición sin teclado ni `role` | Sí | Baja | Código | Corregido |
| F3 | Pointer Events y doble toque | No hay problema: los gestos están bien | — | Código | Sin cambios (no se tocaron los gestos) |
| G1 | `escape()` y `unescape()` en el código de mezcla | Sí (obsoletos, aunque andan en todos los navegadores) | Baja | Código | Corregido sin cambiar el resultado (prueba G2) |
| G2 | Si no existe `StereoPannerNode`, el paneo se ignora sin aviso | Sí, por lectura de código | Baja | Código | Corregido con `PannerNode` en equal-power |
| G3 | Errores de Web Audio sin manejar (sin Web Audio, contexto suspendido o interrumpido) | Sí, por lectura de código | Media | Código | Corregido en parte |
| G4 | Modo silencio del iPhone | Sí, la app no hacía nada al respecto | Media | Código | Se agregó `navigator.audioSession.type = 'playback'` (iOS 17+). **No probado en iPhone** |
| G5 | Compartir `.i3dnut` | No se encontró error de código. Peso: base64 suma 33 % | Baja | Código | Sin cambios. Prueba en celular real: pendiente |
| G6 | Texto de ayuda decía "la real (Spleeter) llega en la próxima prueba" | Sí: ya no es la decisión vigente | Baja | Código | Texto actualizado |

## Detalle

### A. Guardado de sesiones

**Flujo v1:** cada control llama a `apply()`, que llama a `scheduleSave()`. Esa función arma un `setTimeout` de 500 ms que, al cumplirse, lee `CUR` **en ese momento**, captura la mezcla con `capture()` y hace `dbPut(CUR)`.

**Problema 1, confirmado con prueba:** `openTema()` hace `CUR = null` apenas empieza. Si el temporizador vence mientras se decodifica el tema nuevo, encuentra `CUR` en `null` y no guarda nada. Si vence después, `applySession()` del tema nuevo ya cambió `st` y canceló el temporizador. En los dos casos se pierde el último cambio del tema anterior. Como la mezcla vive en `st` y no en el objeto del tema hasta que se captura, tampoco queda en memoria.

**Problema 2, confirmado con prueba:** al recargar o cerrar la página antes de los 500 ms se pierde el cambio. Se agregó primero un guardado en `pagehide`, y la prueba 6b mostró que no alcanza: Chromium cierra la página antes de que la transacción de IndexedDB termine.

**Corrección v2:**
- `scheduleSave()` recuerda **a qué tema** pertenece el cambio (`saveFor`).
- `flushSave()` completa el guardado pendiente de inmediato. Se llama antes de abrir otro tema, compartir, borrar, al ocultar la página y en `pagehide`.
- Las escrituras van en una fila (`saveQ`), de a una y en orden, así que una escritura atrasada no puede pisar a una más nueva.
- Al salir de la página (`pagehide` y `visibilitychange` a oculto) se deja además una copia **sin audio** de la sesión en `localStorage` (`i3d-pend`), que se escribe en el momento. Al volver a abrir la app se aplica a IndexedDB si es más nueva que lo guardado, y se borra. También se borra cuando IndexedDB confirma una escritura igual o más nueva.
- `dbPut` devuelve verdadero o falso según `oncomplete` de la transacción. Si falla, aparece un aviso (con texto propio para `QuotaExceededError`), como mucho uno cada 10 s.
- Durante `applySession()` del tema que se abre, el guardado queda suspendido (`SUSP`) y se hace una sola escritura al final.

### B. Compatibilidad con Safari

Revisión de APIs por versión mínima de Safari (datos de compatibilidad públicos, **no probados en Safari**):

| Uso | Safari mínimo | Antes | Ahora |
| --- | --- | --- | --- |
| `Array.prototype.findLastIndex` | 15.4 | Sin él, no hay LED de pico | Bucle simple, anda en cualquier versión |
| CSS `light-dark()` | 17.5 | Sin él, colores de fondo, texto y bordes inválidos | Variables + `@supports not (color: light-dark(...))` con los mismos colores por `prefers-color-scheme` |
| CSS `overflow-x: clip` | 16 | Ignorado: posible scroll horizontal | `overflow-x: hidden` antes, como respaldo |
| CSS `dvh` | 15.4 | Ignorado en layout horizontal | `vh` antes, como respaldo |
| CSS `:has()` | 15.4 | Solo afecta la disposición de la fila de memorias con el panel abierto | Sin cambios |
| `StereoPannerNode` | 14.1 | Paneo ignorado | `PannerNode` equal-power |
| `??`, `\p{…}` en RegExp | 13.1 y 11.1 | — | Sin cambios |
| `navigator.audioSession` | 17 (iOS) | No se usaba | Se usa solo si existe |

**Compatibilidad declarada en v2:** la única prueba hecha es en **Chromium**. El código quedó revisado para no depender de APIs posteriores a Safari 15.4 sin un respaldo, pero **ninguna versión de Safari está probada**.

### C. Importación de sesiones

Ahora hay una sola validación (`cleanMix` y `cleanSession`) para archivos importados, códigos pegados, memorias y sesiones leídas de la base:

- Documento: `app === 'i3dNut Separador'`; versión `v` 1 o 2; `kind` igual a `file`, `demo` o, solo en v2, `stems`.
- Canales: exactamente 4. Por canal: `v` entre 0 y 1; `pan` entre −1 y 1; `m` y `s` booleanos; `eq` con 3 valores entre −12 y 12. Master entre 0 y 1. Todos números finitos.
- `TV` en {−1, 0, 1, 2, 3}; `REF` en {−18, −14, −10}; memorias solo A a D, cada una validada como mezcla.
- Campos que faltan en sesiones viejas (`eq`, `m`, `s`, `pan`, `TV`, `REF`, `mem`) toman su valor por defecto: **las sesiones v1 siguen entrando**.
- Tamaños: archivo de hasta 150 MB, audio de hasta 100 MB por pista. El base64 se valida con expresión regular y largo múltiplo de 4.
- Audio decodificado: hasta 15 min y 2 canales por pista, y hasta 600 MB en total (Float32). Son valores provisionales: no se midieron en un iPhone.
- Nombre de hasta 120 caracteres.
- **Orden seguro:** se valida, se decodifica y recién si todo salió bien se cambia de tema y se guarda. Si algo falla, no se escribe nada y el tema abierto queda como estaba (prueba 9: 10 archivos inválidos rechazados, base intacta).
- Una sesión dañada leída de la propia base no rompe la app: se abre el tema en 0 dB con un aviso.
- **Formato:** no cambió para lo existente. v1 sigue igual para temas simulados y la demo. v2 se usa solo para temas de pistas reales y agrega `stems` (ver informe, sección 7.3).

### D. Memoria RAM y audio

Ver `05-ALTERNATIVAS-AUDIO-MOVIL.md`. En resumen, Web Audio guarda el audio decodificado en Float32: 4 bytes por muestra y por canal. Una pista estéreo a 48 kHz ocupa 23 MB por minuto, y 4 pistas de 5 minutos, unos 461 MB. A eso se suman los archivos comprimidos que se conservan para guardar y compartir.

Correcciones hechas: `MEMDB` solo se usa si no hay IndexedDB; la lista usa cursor; al detener se desconectan las fuentes y los filtros; al cambiar de tema se sueltan los buffers anteriores.

**Pendiente importante:** al abrir un tema nuevo, el anterior sigue en memoria hasta que el nuevo termina de decodificarse. Con dos temas de 4 pistas, el pico de memoria es la suma de los dos. Ver pendientes.

### E. Bucle de medición

Ahora `kick()` despierta el bucle (play, pausa, stop, búsqueda y apertura de tema). El bucle sigue mientras hay reproducción, LEDs encendidos, picos retenidos, CLIP, agujas en movimiento o la lámpara de pico encendida; después deja de pedir cuadros. Prueba E-rAF: tras la pausa sigue activo, a los 9,8 s está apagado con todos los LEDs en 0, y vuelve con ▶.

### F. Accesibilidad y controles

- Faders: `aria-valuemin` 0, `aria-valuemax` 100, `aria-valuenow` igual a la posición × 100 y `aria-valuetext` con los dB. Teclas: flechas, Re Pág, Av Pág, Inicio (−∞), Fin (+10) y 0 (0 dB).
- Paneo: −100 a 100, con texto "Centro" o "35 % izquierda". Teclas: flechas, Inicio, Fin y 0.
- EQ: −12 a 12 con texto en dB. Teclas: flechas, Inicio, Fin y 0.
- Barra de posición: `role="slider"`, valores en segundos y texto "1:23 de 3:45". Teclas: flechas (±5 s), Re Pág y Av Pág (±30 s), Inicio y Fin.
- L C R, M y S con `aria-pressed`; ▶ alterna su `aria-label` entre Reproducir y Pausa; memorias con "(guardada)" o "(vacía)".
- Los gestos de puntero, el modo fino y el doble toque propio **no se tocaron**.

### G. Otras

- **Web Audio:** si no existe, se avisa y no se rompe. Si el contexto no está en `running` al tocar ▶, se intenta `resume()`. Al volver a la app con audio sonando, también. Una interrupción de iOS (llamada, por ejemplo) no se detecta en la interfaz: pendiente.
- **Modo silencio:** `navigator.audioSession.type = 'playback'` según la documentación de WebKit. Sin probar en iPhone; el texto de ayuda sigue pidiendo sacar el modo silencio.
