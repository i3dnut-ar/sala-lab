# i3dNut Separador · Cambios de v2.1 a v2.2

**Base:** v2.1 tal como se entregó (`anterior/index.v2.1.html`, SHA-256 `6a3e14f3…4203b`).
**Resultado:** `index.html` v2.2 (`i3dSeparador.version = '2.2.0-prototipo'`). Los hashes están en `SHA256SUMS.txt`.
**Diferencias línea por línea:** `docs/diff-v2.1-a-v2.2.patch` (`diff -u`). **Relevamiento previo:** `docs/09-RELEVAMIENTO-v2.1.md`.

Lo que no se hizo:
- **No se tocó:** el artefacto (sigue en la v2), SALA, Supabase ni producción. No se publicó nada.
- **No se agregó:** ninguna dependencia ni servicio. No hay servidor nuevo para la app: `pruebas/servidor_pruebas.py` es solo para las pruebas.
- **No cambió:** ningún control ni el diseño visual, y `logo.jpg` es el mismo.

## Archivos modificados

| Archivo | Cambio |
| --- | --- |
| `index.html` | El código (detalle abajo) |
| `pruebas/tests-v21.mjs` | Las fallas se simulan desde el entorno de pruebas (ya no usa `_prueba`); la base se abre sin número de versión |
| `pruebas/tests.mjs`, `pruebas/tests-v1.mjs` | La base se abre sin número de versión (ahora es la versión 2) |
| `pruebas/servidor_pruebas.py` | Nuevos casos: no responde, lento, archivo sin `Content-Length` y gzip; registra si el navegador cortó |
| `pruebas/visual.mjs` | Compara contra la v2.1 |
| `pruebas/matriz.py`, `README.md` y `docs/` | Actualizados |
| **Nuevos** | `pruebas/tests-v22.mjs` (los 43 casos de la orden), `pruebas/verificar-produccion.py`, `docs/07-CAMBIOS-v2.2.md`, `docs/08-COMPATIBILIDAD-MOVIL.md`, `docs/09-RELEVAMIENTO-v2.1.md`, `docs/10-LIMITACIONES-Y-PENDIENTES-v2.2.md`, `docs/diff-v2.1-a-v2.2.patch`, `anterior/index.v2.1.html` |

## Cambios en `index.html`

### 1. Tiempo máximo de descarga y cancelación

- **Tiempo máximo:** `LIM.timeout = 60000` ms por defecto, configurable por carga con `loadStems(..., { timeoutMs })` (entre 100 y 600.000). Lo informa `i3dSeparador.limites()`.
- **Alcance:** un solo plazo cubre la **conexión y la descarga completa**. El mensaje distingue los dos casos, por ejemplo "Batería: el servidor no respondió en 60 s (tiempo máximo)" o "Bajo: la descarga no terminó en 60 s".
- **Cancelación:** al vencer el plazo o al cancelar, se aborta el pedido (`AbortController`) y se cancela el lector del stream. El temporizador se limpia siempre. `estado().descargasActivas` y `estado().cargando` muestran que no quedó nada activo.
- **Cancelación manual:** `i3dSeparador.cancelarCarga()`.
- **Carga nueva con otra pendiente:** una carga nueva (otro `loadStems`, o abrir un tema desde Mis temas) **cancela la anterior**. La anterior termina con `{ok:false, mensaje:'reemplazada…'}`, sin aviso de error. El turno se controla antes de abrir y entre pista y pista mientras se decodifica, así que **una carga vieja nunca pisa a una nueva**.
- El tema abierto y su mezcla no cambian si la carga falla, vence o se cancela.

### 2. Límite de 100 MB

Se mantiene igual (104.857.600 bytes aceptados; 104.857.601 rechazados), en todas las entradas y antes de decodificar. Además:
- **Por streaming:** se cuenta lo que llega y se corta apenas se pasa el límite, haya `Content-Length` o no. Medido: con 300 MB sin `Content-Length`, el servidor llegó a mandar 106,8 MB antes del corte.
- **No se confía solo en `Content-Length`:** si llegan más bytes que los anunciados (respuesta comprimida), se sigue en trozos y se valida el tamaño real. La v2.1 rechazaba esas descargas como "incompletas" aunque fueran válidas (prueba 9c).
- **Sin copias de más:** con `Content-Length` se reserva **un solo bloque** y se escribe directamente ahí. Sin él, cada trozo se suelta apenas se copia. Una vista que ocupa todo su buffer se usa sin copiar.

### 3. Memoria y decodificación

| Antes (v2.1) | Ahora (v2.2) |
| --- | --- |
| El archivo comprimido quedaba en memoria mientras el tema estaba abierto | Se guarda en la base y **se suelta de la memoria**; se vuelve a leer solo para compartir |
| Un store con todo adentro; cada guardado de mezcla reescribía el audio | **Base versión 2**: `temas` (mezcla, nombres y memorias) y `audio` (archivos). La mezcla se guarda sin tocar el audio, y la lista no lee el audio |
| Copia completa para decodificar siempre | Copia solo si el archivo todavía no está guardado; lo que viene de la base se decodifica sin copiar |
| 4 decodificaciones al mismo tiempo | **De a una pista por vez**, soltando cada archivo apenas se usa; en modo estricto se corta en la primera falla |
| Borrar el tema abierto dejaba el audio cargado | Se cierra el tema (`closeTema`) y se libera. También existe `i3dSeparador.cerrarTema()`, que antes guarda la mezcla |
| Un `RangeError` al reservar memoria se mostraba como "formato no reconocido" | "Voz: no hay memoria suficiente en este dispositivo para esta pista", y el tema anterior se conserva |

- **Migración automática:** al abrir la v2.2 sobre una base de la v1, v2 o v2.1, los audios pasan al store nuevo sin perder temas, mezclas ni memorias (prueba 42).
- **Límite de la migración:** después de migrar, una versión anterior abierta **en el mismo navegador y el mismo dominio** ya no puede abrir la base; avisa que no deja guardar y trabaja solo en memoria.
- **Medido en Chromium** (prueba 18, 5 temas seguidos de 30 MB): la v2.2 queda estable en ~62 MB; la v2.1 en ~92 MB. Esos 30 MB de diferencia son el archivo comprimido que la v2.1 retenía.
- No se fijó ningún tope de memoria nuevo para los celulares: ver `10-LIMITACIONES-Y-PENDIENTES-v2.2.md`.

### 4. Funciones de prueba retiradas

- Se quitaron `i3dSeparador._prueba` (`cortarPista`, `suspenderAudio`) y la marca `s._i` de las fuentes, que solo usaba `cortarPista`.
- La falla de una pista, la interrupción del audio y el error de memoria ahora se simulan **desde el entorno de pruebas**: el script de Playwright envuelve las APIs del navegador antes de que cargue la app.
- `pruebas/verificar-produccion.py` busca `_prueba`, `cortarPista`, `suspenderAudio` y los nombres del entorno de pruebas en `index.html`. **Resultado: ninguna aparición** (`pruebas/resultados-produccion.json`).
- La detección real de fallas (`onended` antes de tiempo y `onstatechange`) sigue en la app y se probó con las simulaciones externas (pruebas 30 a 33).

### 5. Sincronía

Sin cambios de comportamiento: arranque común, tolerancia de 0,1 s con aviso, sin recortes, y las opciones `mismaDuracion` y `parcial`. Si una pista falla, se pausa todo y se reanuda sin ella desde la posición común. Verificado con las pruebas 24 a 33.

### 6. API `window.i3dSeparador`

| Cambio | Detalle |
| --- | --- |
| `version` | `'2.2.0-prototipo'` |
| `loadStems(pistas, opciones)` | Mismas entradas y el mismo resultado `{ok, mensaje, pistas, sincronia}`. Opción nueva: `timeoutMs` |
| Nuevas | `cancelarCarga()`, `cerrarTema()` y `limites()` |
| `estado()` | Suma `cargando` y `descargasActivas` |
| Quitada | `_prueba` |

## Pruebas

Resultados en `docs/03-MATRIZ-DE-PRUEBAS.md`.

**Prueba inestable corregida durante la verificación:** la primera versión de la prueba 36 (Ecualizadores) subía los Graves (100 Hz) sobre ruido blanco y esperaba que el pico subiera más de 1,5 dB. Pasó en la carpeta de trabajo, pero falló una vez en la verificación desde el ZIP limpio (subió 1,5 dB justos). Se cambió a Agudos (+12 dB sube más de 4 dB; −12 dB baja). El ZIP final se volvió a verificar desde cero con la prueba nueva.
