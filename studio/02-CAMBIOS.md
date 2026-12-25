# i3dNut Separador · Registro de cambios v1 → v2

**v1:** `anterior/index.v1.html`, MD5 `5af94baafe23eaadbb4859b73c22156d` (la publicada hasta hoy, sin cambios).
**v2:** `index.html` de esta entrega (MD5 en `MD5SUMS.txt`).
**Alcance:** solo `index.html`. `logo.jpg` no cambió. No se modificó ni publicó nada en i3dNut SALA, Supabase ni producción. El artifact publicado sigue siendo la v1.

Comparación visual: capturas de v1 y v2 sin tema cargado en 390×844, 844×390 y 1280×800, dos veces cada una. Donde v1 y v2 difieren, la diferencia es la misma que aparece entre dos capturas de **la misma** versión (un brillo del canal Master que Chromium no dibuja siempre igual, hasta 24/255). No hay diferencias propias de la v2. Ver `pruebas/resultados-visual.json` y la matriz, sección 3.

## Cambios

| # | Área | Cambio | Por qué | Verificación |
| --- | --- | --- | --- | --- |
| 1 | Guardado | `scheduleSave` recuerda el tema (`saveFor`); nuevo `flushSave()` que guarda ya; fila de escrituras `saveQ` | Hallazgo A1 | Pruebas 5, 13 |
| 2 | Guardado | Respaldo síncrono en `localStorage` (`i3d-pend`) al salir de la página; se recupera al abrir (`pendRecover`) | Hallazgo A2 | Prueba 6b |
| 3 | Guardado | `dbPut` confirma con `oncomplete` y avisa si falla (texto especial si no hay espacio) | Hallazgo A3 | Código revisado. **Sin prueba con cuota llena** |
| 4 | Guardado | Sin escritura doble al abrir un tema (`SUSP` durante `applySession`) | Hallazgo A4 | Código |
| 5 | Compartir | Se comparte `CUR` después de `flushSave()`, no la copia vieja de la base | Hallazgo A5 | Código |
| 6 | Base de datos | `MEMDB` solo si no hay IndexedDB; nuevas `dbGet` y `dbList` (cursor); se quitó `dbAll` | Hallazgos D1 y D2 | Pruebas 5, 6, 12e |
| 7 | Base de datos | Aviso si el navegador no deja usar IndexedDB | Que no se pierdan cambios sin avisar | Código |
| 8 | Medición | Pico retenido sin `findLastIndex` | Hallazgo B1 | Prueba B1 (y B-v1) |
| 9 | Medición | El bucle de `requestAnimationFrame` se duerme cuando no hay nada que mostrar (`kick`, `idle`) | Hallazgo E1 | Prueba E-rAF |
| 10 | Medición | `clip` inicial en −1e9 | El bucle bajo demanda dejaba el LED de CLIP prendido los primeros 2 s | Comparación visual |
| 11 | CSS | Variables `--trk`, `--brd`, `--inv` en lugar de `light-dark()` directo, más un bloque `@supports not` con los mismos colores | Hallazgo B2 | Comparación visual (sin cambios en Chromium). **Sin probar en Safari** |
| 12 | CSS | Respaldo `overflow-x:hidden` y `vh` antes de `clip` y `dvh` | Hallazgo B3 | Comparación visual |
| 13 | Importar | Validación completa (`cleanMix`, `cleanSession`, `unb64s`), límites `LIM`, mensajes con el motivo | Hallazgos C1 y C2 | Pruebas 8 y 9 |
| 14 | Abrir tema | `openTema` en dos pasos: `prepare()` decodifica; si sale bien se cambia, si no, el tema abierto queda igual. Turno `OPEN`: si se piden dos temas seguidos, gana el último | Hallazgo C3 | Pruebas 9, 12d |
| 15 | Importar | "Sesión importada" recién cuando el tema abrió bien | Hallazgo C4 | Prueba 8 |
| 16 | Pegar código | Valida; las memorias del código solo ocupan lugares vacíos y las tuyas se conservan | Hallazgo C5 | Prueba 10c |
| 17 | Código de mezcla | `TextEncoder` y `TextDecoder` en lugar de `escape` y `unescape`; mismo texto resultante | Hallazgo G1 | Prueba G2 |
| 18 | Audio | `mkPan()`: `StereoPannerNode` o, si no existe, `PannerNode` equal-power | Hallazgo G2 | Prueba G1 (con `StereoPanner` borrado) |
| 19 | Audio | `ensure()` maneja falta de Web Audio y errores al crear el contexto; ▶ y la vuelta a la app intentan `resume()` | Hallazgo G3 | Código |
| 20 | Audio | `navigator.audioSession.type = 'playback'` si existe | Hallazgo G4 | **Sin probar en iPhone** |
| 21 | **Motor** | Modelo por pista `TRK[i] = {state, buf, f, dur, err}`; `bufs` desaparece | Tarea 2 | Pruebas 1, 12, 12b–12f |
| 22 | **Motor** | `start()` programa todas las fuentes en el mismo instante (`ac.currentTime + 0,05`). Una pista más corta que la posición no arranca; la duración total es la de la más larga | Tarea 2 | Prueba 12 (anulación ≤ −97,8 dBFS) y 12b |
| 23 | **Motor** | Nuevo tipo de tema `stems` (4 pistas reales, cada una opcional) guardado en IndexedDB y compartible en formato `.i3dnut` v2 | Tarea 2 | Pruebas 12e, 12f, 8b |
| 24 | **Motor** | `window.i3dSeparador` con `loadStems()`, `tracks()`, `estado()`, `picos()`, `version` | Punto de entrada para SALA y para pruebas | Pruebas 12–12f |
| 25 | Consola | Con pistas reales, un canal sin pista o con error atenúa el nombre (y lo tacha si hubo error), con un `title` que explica | Que no se confunda silencio con falla | Prueba 12b. En los modos demo y simulado no cambia nada |
| 26 | Accesibilidad | Valores ARIA en faders, paneo, EQ y barra; teclado en la barra; Inicio, Fin y 0; `aria-pressed` en L C R, M y S | Hallazgos F1 y F2 | Prueba F1 |
| 27 | Limpieza | Se quitó `UND`, que no se usaba. `push()` queda (apaga la marca de memoria activa) | Hallazgo v1 n.º 1 | Código |
| 28 | Texto | Ayuda "i": "la real llegará con i3dNut SALA PRO" en vez de "Spleeter" | Hallazgo G6 | Código |
| 29 | Avisos | El aviso dura 2,6 s (antes 2,2 s) | Los mensajes de error ahora dicen el motivo y son más largos | Pruebas 8 y 9 |
| 30 | Transporte | `halt()` desconecta fuentes y filtros; ▶ alterna `aria-label` | Memoria y accesibilidad | Pruebas 2–4 |

## Lo que no cambió

- La interfaz, los skins, los layouts, los gestos (arrastre relativo, modo fino y doble toque propio), la ley de los faders, la cadena de EQ, Mute, Solo, Tocá vos, las memorias y la medición.
- La simulación con un tema propio sigue igual y sigue marcada como simulación (`mode = 'file'`, filtros `F`, `fakeSplit`).
- La base IndexedDB sigue en la versión 1 y el store `temas` es el mismo: los temas guardados con la v1 abren en la v2.
- El formato `.i3dnut` v1 es el mismo, y el código de mezcla `I3D1:` también, byte por byte.
