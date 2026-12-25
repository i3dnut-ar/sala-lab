# i3dNut Separador · Informe técnico v2

**Fecha:** 23/12/2026
**Versión:** v2, actualizado para **v2.2.2** (`window.i3dSeparador.version = '2.2.2-prototipo'`; correcciones de IndexedDB en `docs/07-CAMBIOS-v2.2.1.md` y `docs/07-CAMBIOS-v2.2.2.md`). Lo que cambió está en `docs/07-CAMBIOS-v2.1.md` y `docs/07-CAMBIOS-v2.2.md`; las secciones afectadas de este informe están corregidas y marcadas "(v2.1)" o "(v2.2)". **La v2.2 no está en el artefacto:** el artefacto sigue mostrando la v2.
**Reemplaza a:** el informe v1 del mismo día, que se conserva sin cambios en `anterior/informe-tecnico-v1.md`. La sección 12 resume qué cambió respecto de ese informe.

| Archivo | Rol |
| --- | --- |
| `index.html` | Toda la aplicación: HTML, CSS y JavaScript en un solo archivo. MD5 en `MD5SUMS.txt` |
| `logo.jpg` | Logo, 800 × 388 px. **Sin cambios** (MD5 `bafc8e5dc8efd9a0d5890bd87a1587df`) |

Son los únicos archivos que necesita la app. Esta carpeta trae además la documentación (`docs/`), las pruebas (`pruebas/`) y la versión anterior (`anterior/`).

**Documentos de esta entrega:**

| Documento | Contenido |
| --- | --- |
| `docs/00-INFORME-TECNICO-v2.md` | Este informe |
| `docs/01-AUDITORIA-HALLAZGOS.md` | Hallazgos A a G: si se confirmaron, severidad y evidencia |
| `docs/02-CAMBIOS.md` | Registro de cambios de v1 a v2 |
| `docs/03-MATRIZ-DE-PRUEBAS.md` | Matriz de pruebas con resultados reales y lo no probado |
| `docs/04-ARQUITECTURA-SALA-PRO.md` | Diseño de la integración con SALA PRO (no implementado) |
| `docs/05-ALTERNATIVAS-AUDIO-MOVIL.md` | Memoria con 4 pistas y alternativas para celulares |
| `docs/06-PENDIENTES.md` | Lo que sigue pendiente |
| `docs/07-CAMBIOS-v2.1.md` | Cambios de v2 a v2.1 |
| `docs/07-CAMBIOS-v2.2.md`, `08`, `09`, `10` | v2.2: cambios, pruebas en celulares, relevamiento previo y limitaciones |

---

## 0. Marcas de estado

| Marca | Significado |
| --- | --- |
| **[IMPLEMENTADO]** | Existe en el código |
| **[PROBADO-AUTO]** | Verificado con las pruebas automáticas de `pruebas/tests.mjs` en **Chromium sin interfaz** (ID entre paréntesis) |
| **[VISTO-iPHONE]** | El dueño lo usó o lo vio en su iPhone **en la v1**. Los cambios de la v2 todavía no se vieron en un iPhone |
| **[SIMULADO]** | Imitación: no hace todavía lo que hará el producto final |
| **[PENDIENTE]** | No existe en el código |

Ninguna función está probada en Safari ni en un dispositivo real con la v2.

---

## 1. Resumen

i3dNut Separador es una consola de mezcla para practicar con las pistas separadas de un tema (Voz, Batería, Bajo y Resto), pensada como función Pro dentro de i3dNut SALA.

**Qué es real:**
- La consola completa: faders, paneo, EQ, Mute, Solo, Tocá vos, memorias, LEDs, VU, skins y layouts.
- **Nuevo en v2:** el motor recibe **4 pistas independientes**, cada una con su buffer, su estado, su duración y su error, y las reproduce sincronizadas a la muestra (prueba 12). Se cargan con `window.i3dSeparador.loadStems()`.
- El guardado de temas y sesiones en el dispositivo, ahora sin pérdidas al cambiar de tema o cerrar (pruebas 5, 6, 6b).
- El archivo `.i3dnut` (v1 y v2), con validación completa al importar (pruebas 8 y 9), y el código de mezcla.

**Qué es simulado:**
- **La separación de un tema propio.** Con "Cargar tema", los 4 canales reciben el mismo audio, cada uno con un filtro distinto, y la barra "Separando…" es una animación de tiempo fijo. No cambió en la v2 y sigue marcado en el código como simulación (`mode = 'file'`).
- **La demo:** 4 pistas reales e independientes, pero sintetizadas dentro de la app.

**Qué no existe:** proveedor de separación, backend, cuentas, créditos, cobros, integración con SALA y modo sin conexión. La v2 no tiene botón para cargar 4 pistas: solo el punto de entrada `loadStems()`, que va a usar SALA.

---

## 2. Cómo ejecutar el prototipo

### Opción A, recomendada: servidor local

```bash
# en la carpeta donde están index.html y logo.jpg
python3 -m http.server 8000
# abrir: http://localhost:8000/index.html
```

### Opción B: abrir el archivo directo

Doble clic en `index.html`, con `logo.jpg` al lado. La interfaz y el audio andan. `loadStems()` con URLs **no** anda en `file://` (el navegador bloquea `fetch`): con ArrayBuffer o File sí.

### Requisitos

- Navegador con Web Audio API, IndexedDB y Pointer Events. **Probado:** Chromium 158 sin interfaz. **Sin probar:** Safari, Firefox y dispositivos reales. El código no depende de APIs posteriores a Safari 15.4 sin un respaldo, pero eso no es una prueba.
- Internet solo para Google Fonts; sin conexión se usan las fuentes del sistema.
- En iPhone: la v2 pide `audioSession.type = 'playback'` (iOS 17+) para sonar con el modo silencio. **No está probado.** Si no suena, sacá el modo silencio.

### Recorrido para reproducir las funciones

1. **Demo:** tocá ▶ con la app recién abierta. Aparece "Separando pistas…" (animación) y empieza el loop.
2. **Faders:** arrastrá; alejá el dedo más de 40 px hacia el costado para el modo fino; doble toque para 0 dB. Con teclado: flechas, Re Pág, Av Pág, Inicio, Fin y 0.
3. **Paneo:** arrastre vertical, L C R, doble toque para el centro; con teclado, flechas, Inicio, Fin y 0.
4. **EQ:** tocá EQ en un canal; Plano y ✕.
5. **Mute, Solo y Tocá vos:** M, S y la fila "Tocá vos".
6. **Memorias:** tocá A vacía para guardar; cambiá algo; tocá A para recuperar; mantené 600 ms para sobrescribir.
7. **Skin y calibración:** tecla Skin · VU.
8. **Tema propio (simulado):** Cargar tema → MP3, WAV o M4A, de hasta 100 MB.
9. **Persistencia:** cambiá la mezcla y recargá **enseguida**: el cambio queda.
10. **Cambiar de tema:** mové un fader y abrí otro tema de Mis temas en menos de medio segundo; al volver, el cambio está.
11. **Compartir e importar:** Mis temas → Compartir; Mis temas → Importar sesión. Probá también un archivo roto: se rechaza con el motivo y no cambia nada.
12. **Pistas reales (nuevo):** con el servidor local corriendo en la carpeta de la entrega, abrí la consola del navegador y ejecutá:
    ```js
    const A = '/pruebas/archivos/';
    await i3dSeparador.loadStems({
      voz: A + 'PRUEBA_stem_voz_ruidoA.wav',
      bateria: A + 'PRUEBA_stem_bateria_ruidoA_invertido.wav',
      bajo: A + 'PRUEBA_stem_bajo_ruidoB.wav',
      resto: A + 'PRUEBA_stem_resto_ruidoB_invertido.wav'
    }, { name: 'PRUEBA anulación' });
    ```
    Tocá ▶: los 4 canales marcan señal y **el master queda en silencio**, porque las pistas se anulan de a pares. Poné Mute en Batería y el master suena. Es la demostración de que están sincronizadas a la muestra. Con `PRUEBA_stem_resto_4s.wav` en Resto y `null` en Batería se ve una pista corta y un canal sin pista (nombre atenuado).
13. **Layouts:** girá el celular o abrí en una PC de 900 px o más.

### Cómo correr las pruebas automáticas

(v2.1) Las instrucciones actualizadas están en `README.md`, sección 5. Las suites son `pruebas/tests-v21.mjs` (nuevas), `pruebas/tests.mjs` (regresión), `pruebas/tests-v1.mjs` (hallazgos de la v1 y migración) y `pruebas/visual.mjs` (v2 contra v2.1).

---

## 3. Arquitectura técnica

### 3.1 Estructura

| Bloque | Contenido |
| --- | --- |
| `<head>` | Metadatos, Google Fonts y un `<style>` con todo el CSS |
| `<body>` | Encabezado, módulos de transporte y control, consola `#desk`, EQ `#eq`, globo `#bub`, aviso `#toast` y Mis temas `#lib` |
| `<script>` | Un script en línea encerrado en `{ … }`. La única variable global es `window.i3dSeparador` (nuevo) |

### 3.2 Dependencias

- **Bibliotecas JavaScript:** ninguna.
- **Externo:** Google Fonts. **Local:** `logo.jpg`.
- **APIs:** `AudioContext` (o `webkitAudioContext`), `OfflineAudioContext`, `AudioBufferSourceNode`, `GainNode`, `BiquadFilterNode`, `StereoPannerNode` o `PannerNode` como respaldo, `AnalyserNode`, `ChannelSplitterNode`, `OscillatorNode`, `decodeAudioData`; `indexedDB`, `localStorage`, `navigator.storage.persist`; `fetch` (solo `loadStems` con URLs); `TextEncoder` y `TextDecoder`; `navigator.canShare`, `navigator.share` y `navigator.clipboard`; `navigator.audioSession` si existe; Pointer Events y `requestAnimationFrame`.

### 3.3 Estado

```js
const CH  = [{n:'Voz'},{n:'Batería'},{n:'Bajo'},{n:'Resto'}];
const st  = CH.map(() => ({ v:.78, pan:0, m:false, s:false, eq:[0,0,0] }));
const ms  = { v:.78 };          // Master
let TV = -1, REF = -14;
let CUR = null;                 // tema abierto
// v2: una entrada por canal
let TRK = [{ i, name, state:'empty'|'loading'|'ok'|'error', buf:AudioBuffer|null, f:filtro|null, dur:segundos, err:'' }, …×4];
let mode = 'demo' | 'file' | 'stems';
// transporte: ac, nodes[], srcs[], dur (la pista más larga), off, t0, playAt, playing
// guardado: saveT, saveFor, saveQ, SUSP
const LIM = { file:100 MB, imp:150 MB, dur:15 min, dec:600 MB, name:120 };
```

### 3.4 Cadena de audio [IMPLEMENTADO] [PROBADO-AUTO (11, 12, G1)]

```
Por canal (×4):
  AudioBufferSource (la pista de ese canal)
    → [BiquadFilter de simulación: solo en modo 'file']
    → Gain "g" (fader) → EQ (lowshelf 100 Hz · peaking 1 kHz · highshelf 8 kHz)
    → Gain "mu" (Mute, Solo o Tocá vos) → paneo (StereoPanner o PannerNode equal-power)
    → Analyser → LEDs del canal → Master
Master → Analyser → LEDs Master → salida
Master → ChannelSplitter → 2 Analyser → VU L y R → Gain 0 → salida
```

### 3.5 Los tres modos de carga

| Modo | Origen | Qué recibe cada canal | Estado |
| --- | --- | --- | --- |
| `demo` | Sintetizada con `OfflineAudioContext` | Su propia pista (4 buffers mono a 22.050 Hz, 19,2 s, en loop) | [IMPLEMENTADO] [PROBADO-AUTO (10, 11)]. Pistas sintetizadas |
| `file` | "Cargar tema" | **El mismo buffer** con un filtro distinto: Voz bandpass 1100 Hz, Batería highpass 2600 Hz, Bajo lowpass 170 Hz, Resto bandpass 550 Hz | [IMPLEMENTADO] [PROBADO-AUTO (1–4)] **[SIMULADO]** |
| `stems` | `i3dSeparador.loadStems()`, Mis temas o `.i3dnut` v2 | **Su propio archivo**, sin filtros. Si falta, silencio y `state = 'empty'`; si falla, `state = 'error'` | [IMPLEMENTADO] [PROBADO-AUTO (12, 12b–12f)] |

### 3.6 Abrir un tema (`openTema`) [IMPLEMENTADO] [PROBADO-AUTO (5, 9, 12d)]

1. `flushSave()`: guarda ya lo pendiente del tema actual.
2. `prepare(t)`: decodifica todo (`decode` + `checkBuf`) y arma un `TRK` nuevo. El tema actual **sigue sonando**.
3. Si falla, aviso con el motivo, el texto del display vuelve a como estaba y **no cambia nada más**.
4. Si se pidió otro tema mientras tanto (turno `OPEN`), este se descarta.
5. Si sale bien: pausa, cambia `TRK`, `mode` y `dur`, valida la sesión guardada (si está dañada, arranca en 0 dB con aviso), la aplica sin disparar guardados y hace una sola escritura.

### 3.7 Transporte [IMPLEMENTADO] [PROBADO-AUTO (2, 3, 3b, 4, 12)]

| Acción | Cómo funciona |
| --- | --- |
| ▶ | `start(at)`: todas las pistas con `state = 'ok'` arrancan en el mismo `cuando = ac.currentTime + 0,05`. Una pista más corta que `at` no arranca. En la demo, loop |
| ❚❚ | Guarda la posición y detiene todas las fuentes |
| ■ | Detiene y vuelve a 0 |
| Buscar | Barra (tocar o arrastrar) o teclado: se recrean todas las fuentes con un `cuando` común |
| Fin | En `file` y `stems`, al llegar a la duración de la pista más larga se detiene y vuelve a 0 |
| ▶ sin tema | Abre el último tema guardado (o la demo) y arranca |
| Bucle de pantalla | Corre mientras suena o mientras caen LEDs y agujas; después se duerme hasta el próximo `kick()` [PROBADO-AUTO (E-rAF)] |

### 3.8 Punto de integración `window.i3dSeparador` [IMPLEMENTADO] [PROBADO-AUTO (12, 12b–12f)]

| Miembro | Devuelve |
| --- | --- |
| `version` | `'2.2.2-prototipo'` |
| `loadStems(pistas, {name, id, parcial, mismaDuracion})` (v2.1) | `Promise<{ok, mensaje, pistas, sincronia}>`; nunca lanza error. `pistas` es `[voz, bateria, bajo, resto]` o `{voz, bateria, bajo, resto}`; cada una puede ser URL, ArrayBuffer, vista (Uint8Array, etc.), Blob/File o `null`. Límite de 100 MB por pista, controlado antes de decodificar. **Por defecto, si una pista pedida falla no se abre nada** y el tema anterior queda igual; `parcial:true` abre igual con ese canal marcado. Duraciones distintas: se avisa (o se rechaza con `mismaDuracion:true`); nunca se recorta |
| `sincronia()` (v2.1) | `{referencia, tolerancia, frecuencia, coherente, aviso, pistas:[{canal, estado, duracion, muestras, diferencia, inicioAudible, error}], ultimoArranque:{cuando, posicion, fuentes:[{canal, cuando, desde}]}}` |
| `cancelarCarga()` (v2.2) | Cancela la carga en curso (descargas y decodificación pendiente); el tema abierto no cambia |
| `cerrarTema()` (v2.2) | Guarda la mezcla, detiene todo y libera el audio del tema abierto |
| `limites()` (v2.2) | `{bytesPorPista: 104857600, tiempoMaximoMs: 60000, toleranciaDuracionS: 0.1}` |
| (v2.2) `_prueba` | **Retirado.** Las fallas se simulan desde el entorno de pruebas |
| (v2.2) `loadStems` | Opción `timeoutMs` (por defecto 60.000 ms, conexión y descarga). Una carga nueva cancela la pendiente |
| `tracks()` | `[{canal, estado, duracion, error}]` |
| `estado()` | `{modo, reproduciendo, posicion, duracion, tema, bucleActivo, cargando, descargasActivas, almacenamiento}` (`cargando` y `descargasActivas` desde la v2.2; `almacenamiento` desde la v2.2.1: `abriendo`, `lista`, `bloqueada`, `error`, `cerrada` o `sin-indexeddb`) |
| `picos()` | `{canales:[dBFS ×4], master:dBFS}` en este instante, o `null` sin audio |

Contrato completo con el backend: `docs/04-ARQUITECTURA-SALA-PRO.md`.

---

## 4. Interfaz, módulo por módulo

Sin cambios visuales respecto de la v1 (comparación de capturas en `03-MATRIZ-DE-PRUEBAS.md`, sección 3). La única diferencia visible está solo en modo `stems`: un canal sin pista o con error atenúa el nombre (y lo tacha si hubo error), y el `title` del nombre explica el motivo.

| Módulo | IDs | Estado |
| --- | --- | --- |
| Encabezado | `.top` | [IMPLEMENTADO] [VISTO-iPHONE] |
| Transporte | `#file`, `#libb`, `#infob`/`#infop`, `#play`, `#stop`, `#time`, `#song`, `#bar`/`#barf` | [IMPLEMENTADO] [PROBADO-AUTO] [VISTO-iPHONE]. Barra con teclado y ARIA (nuevo) |
| Progreso | `#prog` | **[SIMULADO]**. Solo en la demo y en el modo `file` |
| Control | `#tv`, `#setb`/`#setp`, `#skins`, `#cal`, `#mem` | [IMPLEMENTADO] [VISTO-iPHONE] |
| Consola | `#desk`, `#strips`, `.strip[data-i]` | [IMPLEMENTADO] [VISTO-iPHONE] |
| EQ | `#eq`, `#eqflat`, `#eqx` | [IMPLEMENTADO] [PROBADO-AUTO] |
| Mis temas | `#lib`, `#imp`, `#codeb`/`#codep`, `#shp`, `#libl` | [IMPLEMENTADO] [PROBADO-AUTO]. Los temas de pistas reales se marcan "Pistas separadas" |
| Avisos | `#toast` (2,6 s, antes 2,2 s, para leer los motivos de error), `#bub` | [IMPLEMENTADO] |

El texto de ayuda "i" ahora dice que la separación real "llegará con i3dNut SALA PRO" (antes nombraba a Spleeter).

---

## 5. Controles

### 5.1 Faders [IMPLEMENTADO] [PROBADO-AUTO (F1)] [VISTO-iPHONE]

Ley posición → dB sin cambios (0 = −∞; 0,05 = −60; 0,2 = −40; 0,3 = −30; 0,4 = −20; 0,58 = −10; 0,68 = −5; 0,78 = 0; 0,9 = +5; 1 = +10). Arrastre relativo, modo fino a más de 40 px en horizontal (× 0,15), doble toque propio (350 ms y 30 px) a 0 dB. **Nuevo:** teclado con flechas ±0,02, Re Pág y Av Pág ±0,1, Inicio (−∞), Fin (+10) y 0 (0 dB); ARIA con posición × 100 y texto en dB.

### 5.2 Mute, Solo y Tocá vos [IMPLEMENTADO] [PROBADO-AUTO (11)]

`mu = (m || i === TV || (haySolo && !s)) ? 0 : 1`. **Con pistas reales**, Tocá vos saca de verdad el instrumento. **Con un tema propio** saca una banda de frecuencias **[SIMULADO]**. En la demo, la pista sintetizada.

### 5.3 Memorias A a D [IMPLEMENTADO] [PROBADO-AUTO (7, 7b, 13)]

Sin cambios de uso. Guardan faders, paneo, Mute, Solo, EQ y Master; no guardan Tocá vos, calibración ni skin. Son por tema. **Nuevo:** se validan al leer, y "Pegar código" ya no borra tus memorias.

### 5.4 Skins y 5.5 Layouts [IMPLEMENTADO] [VISTO-iPHONE en v1]

Sin cambios. En CSS se reemplazó `light-dark()` directo por variables con respaldo para Safari anterior a 17.5, con los mismos colores (sin diferencia visual en Chromium).

---

## 6. Medición [IMPLEMENTADO] [PROBADO-AUTO (10, B1)]

Sin cambios de comportamiento: LEDs de 20 segmentos (pico, caída 13 dB/s, retención 1,5 s, CLIP 2 s) y VU (promedio rectificado × 1,1107; aguja de segundo orden ω = 2π × 2,1, ζ = 0,8; REF −18, −14 o −10). **Nuevo:** el pico retenido ya no depende de `findLastIndex`, y el bucle se duerme sin audio.

---

## 7. Datos y persistencia

### 7.1 IndexedDB [IMPLEMENTADO] [PROBADO-AUTO (5, 6, 6b, 12e, 13, M1)]

(v2.2) Base `i3d-separador` **versión 2**, con dos stores y `keyPath: 'id'`: `temas` (datos livianos y mezcla, sin audio) y `audio` (`{id, bytes}` para `file`, `{id, stems:[ArrayBuffer|null ×4]}` para `stems`). Al abrir una base versión 1 se migra sola. El registro de `temas` es el de abajo, **sin** `bytes`; en `stems` cada elemento queda como `{name, type, size}`, `null` o `{err}`. Lo que sigue describe el formato de la versión 1:

```js
{ id, name, kind: 'file'|'demo'|'stems', updated, session: { st:[…×4], mv, TV, REF, mem:{A..D} },
  // kind 'file':  type, size, bytes: ArrayBuffer
  // kind 'stems': size (suma), stems: [ {name, type, size, bytes} | null | {err} ] ×4   ← nuevo
}
```

- **Guardado:** 500 ms después del último cambio, atado al tema que se modificó. Se completa en el momento al cambiar de tema, compartir, borrar u ocultar la página. Escrituras en fila y confirmadas con `oncomplete`; aviso si fallan.
- **Respaldo al salir:** `localStorage['i3d-pend']` con la sesión sin audio, aplicado al volver a abrir.
- **Ids nuevos:** `'t' + tiempo en base 36 + 4 caracteres al azar`, para que no choquen.
- **Lista:** con cursor, sin retener todos los audios a la vez.
- **Sin IndexedDB:** aviso y respaldo en memoria (se pierde al recargar).
- **Compatibilidad:** los temas guardados por la v1 abren en la v2 (prueba M1).

### 7.2 localStorage

`i3d-skin`, `i3d-tv`, `i3d-vuref` e `i3d-set` sin cambios; **nuevo** `i3d-pend`.

### 7.3 Archivo `.i3dnut` [IMPLEMENTADO] [PROBADO-AUTO (8, 9)]

- **v1** (sin cambios, para `file` y `demo`): `{app, v:1, name, kind, type, size, session, audio:base64|null}`.
- **v2** (nuevo, solo `stems`, prueba 8b): `{app, v:2, name, kind:'stems', size, session, stems:[{name, type, size, audio:base64} | null ×4]}`.
- **Validación al importar** (`cleanSession` y `unb64s`): ver `01-AUDITORIA-HALLAZGOS.md`, punto C. Si algo falla, no se guarda nada y el tema abierto sigue igual.

### 7.4 Código de mezcla [IMPLEMENTADO] [PROBADO-AUTO (10c, G2)]

`"I3D1:" + base64(UTF-8(JSON {name, session}))`. Con `TextEncoder` en lugar de `unescape(encodeURIComponent())`: resultado idéntico. Al pegarlo se valida; las memorias del código solo ocupan lugares vacíos.

---

## 8. Matriz de estado

| Función | Implementado | Probado | Simulado | Pendiente |
| --- | --- | --- | --- | --- |
| Consola 4 canales + Master | Sí | Auto + iPhone (v1) | — | Ver la v2 en iPhone |
| Faders, paneo, EQ, M/S (con teclado y ARIA) | Sí | Auto | — | VoiceOver |
| Tocá vos | Sí | Auto | Con tema propio | — |
| Memorias A a D | Sí | Auto | — | — |
| LEDs y VU | Sí | Auto | — | — |
| Skins y layouts | Sí | Comparación visual en Chromium + iPhone (v1) | — | Safari |
| **4 pistas independientes sincronizadas** | **Sí** | **Auto (anulación ≤ −97,8 dBFS)** | — | Pistas reales de un proveedor |
| Pistas de distinta duración, faltantes o con error (v2.1: avisos, modo estricto, falla en vivo) | Sí | Auto | — | — |
| Demo de 4 pistas | Sí | Auto | Pistas sintetizadas | — |
| Carga de tema propio | Sí | Auto (WAV) | Separación por filtros | Separación real |
| "Separando…" | Sí | — | Sí | Progreso real |
| Guardado sin pérdidas (cambio de tema, recarga) | Sí | Auto | — | Probar en Safari |
| Importación validada | Sí | Auto (1 válida + 10 inválidas) | — | — |
| `.i3dnut` v2 (pistas) | Sí | Auto (guardar, reabrir e importar) | — | — |
| Compartir con el menú del sistema | Sí | No | — | Celular real |
| Modo silencio (`audioSession`) | Sí | No | — | iPhone con iOS 17+ |
| Backend, créditos e integración con SALA | No | — | — | Diseño en `04-ARQUITECTURA-SALA-PRO.md` |
| Service worker | No | — | — | Con la PWA de SALA |

---

## 9. Limitaciones conocidas

Están todas en `06-PENDIENTES.md`. Las más importantes:
1. La v2 no tiene pruebas en Safari ni en iPhone.
2. Memoria con 4 pistas largas: calculada, no medida; los límites son provisionales.
3. Al cambiar de tema, los dos temas están en memoria durante la decodificación.
4. Con un tema propio, la separación sigue siendo una simulación por filtros.

---

## 10. Decisiones

Las de la v1 siguen vigentes (Pro de $16.000 ARS por mes, 1 tema de regalo, packs con precio por tema y sin hablar de "oferta"; nada de modelos Demucs; proveedor que cobre por uso; solo Supabase y herramientas gratis o baratas; claves y créditos solo en el servidor; skins sin marcas). Nuevas:
- **Proveedor candidato:** LALAL.AI, con puntos a confirmar antes de gastar (ver arquitectura, sección 4).
- **El motor no simula pistas:** si solo hay un archivo, se usa el modo `file`, marcado como simulación; el modo `stems` solo acepta pistas independientes.
- **Formato `.i3dnut`:** v1 se mantiene igual; v2 solo para pistas.
- **Base de datos:** se queda en la versión 1 para no migrar los temas guardados.

---

## 11. Pendientes para SALA PRO

Ver `04-ARQUITECTURA-SALA-PRO.md` (sección 6, etapas) y `06-PENDIENTES.md`.

---

## 12. Qué cambió respecto del informe v1

| Sección del informe v1 | Cambio |
| --- | --- |
| 1. Resumen | Se agrega el motor de 4 pistas independientes como función real |
| 2. Requisitos | Ya no dice "Safari 15 o posterior": solo Chromium está probado |
| 3.3 Estado | `bufs` se reemplaza por `TRK`; modo `stems`; variables de guardado y `LIM` |
| 3.4 Cadena | Paneo con respaldo de `PannerNode` |
| 3.5 Carga y reproducción | Arranque programado en común, pistas de distinta duración y bucle bajo demanda |
| 5.1 Faders | Teclado y ARIA |
| 7.1 IndexedDB | Guardado atado al tema, fila de escrituras, respaldo en `localStorage`, tipo `stems` y cursor |
| 7.3 `.i3dnut` | Validación completa y formato v2 |
| 7.4 Código | Sin `escape` ni `unescape`; respeta tus memorias |
| 9. Problemas conocidos | De los 13 de la v1: corregidos el 1 (`UND`), 3 (en parte: aviso de cuota), 4, 5, 6, 9, 10, 11 (en parte, sin probar) y 13. Siguen el 2 (memoria: ahora con análisis), 7, 8 y 12 |
| 11. Pendientes | El paso 2 (reemplazar la simulación por un buffer por pista) **está hecho** para el modo `stems` |
