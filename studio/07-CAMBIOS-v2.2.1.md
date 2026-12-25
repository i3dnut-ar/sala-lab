# i3dNut Separador · Corrección v2.2.1 (IndexedDB bloqueada por una pestaña anterior)

**Base:** v2.2 tal como se entregó (`anterior/index.v2.2.html`, SHA-256 `23fb2230a8d68a56c7eb10988653f3c9f842da0a83bc2cf7deadf89d47c82adc`).
**Resultado:** `index.html` v2.2.1 (`i3dSeparador.version = '2.2.1-prototipo'`). Diferencias línea por línea en `docs/diff-v2.2-a-v2.2.1.patch`.
**Alcance:** solo el problema reportado. No se tocaron el mixer, el audio, la sincronía, la carga de pistas ni el diseño. No se tocaron el artefacto, SALA, Supabase ni producción, y no se publicó nada.

## 1. El problema, confirmado en el código de la v2.2

En `idbOpen()`, `onblocked` resolvía la apertura con `null`. La app pasaba a usar la memoria temporal (`MEMDB`), pero la solicitud a IndexedDB seguía viva. Cuando la otra pestaña se cerraba, `onsuccess` asignaba `idb` igual. Desde ese momento la app cambiaba sola de almacenamiento: lo guardado en memoria no estaba en la base, y la biblioteca mostrada antes (vacía) no coincidía con la real.

Además, si la migración fallaba (`onerror`), la app también caía a memoria y mostraba **Mis temas vacía**, como si no existieran temas.

## 2. Qué cambió en `index.html`

Solo la capa de almacenamiento y las compuertas que dependen de ella:

- **Estado único del almacenamiento** (`DBST`, informado en `i3dSeparador.estado().almacenamiento`):

  | Estado | Cuándo |
  | --- | --- |
  | `abriendo` | Al arrancar |
  | `bloqueada` | Otra pestaña con una versión anterior tiene la base abierta y no deja migrar |
  | `lista` | La base abrió (y migró, si hacía falta) |
  | `error` | La apertura o la migración fallaron con datos existentes, o la base tiene una versión más nueva |
  | `cerrada` | Otra pestaña abrió una versión más nueva de la base |
  | `sin-indexeddb` | El navegador no permite IndexedDB |

- **`onblocked` ya no resuelve:** pasa a `bloqueada`, muestra un aviso fijo (en el panel `#prog` que ya existía) pidiendo cerrar las otras pestañas de i3dNut Separador, y **sigue esperando la misma solicitud**. Cuando se libera, la migración termina, aparece "Listo: Mis temas quedó actualizado" y recién ahí se habilita la app.
- **Memoria temporal solo en `sin-indexeddb`:** se decide únicamente cuando no hay ninguna solicitud pendiente (no existe IndexedDB, `open()` falla en el acto o el error no involucra datos existentes). **Nunca se cambia sola entre la base y la memoria.**
- **Compuertas mientras la base no está lista** (`abriendo`, `bloqueada`, `error`, `cerrada`):
  - **No se puede:** abrir un tema (ni siquiera la demo), `loadStems`, Cargar tema, Importar sesión, ni abrir, compartir o borrar desde Mis temas. Cada intento muestra el motivo.
  - **No se escribe ni se lee nada:** la lectura y la escritura devuelven vacío o falso, y nunca usan la memoria temporal.
  - **Mis temas muestra el aviso,** no una lista vacía.
- **Respuestas tardías:** si llega un `onsuccess` o un `onerror` cuando ya se tomó otra decisión, se ignora (y la conexión tardía se cierra).
- **Error de migración:** pasa a `error`, con un aviso que dice que los temas siguen guardados y que hay que recargar para reintentar. La migración corre en la única transacción de actualización: si falla, **la base vuelve entera a la versión anterior**, sin pérdidas ni duplicados (prueba C2). Al reintentar, migra completa (prueba D2).
- **Otra pestaña con una versión más nueva:** la v2.2.1 cierra su conexión para no bloquearla, pasa a `cerrada` y avisa que hay que recargar. No escribe más (prueba F1).
- El respaldo de mezcla en `localStorage` y la recuperación del último tema se aplican **recién con la base lista**.

## 3. Pruebas

| Suite | Resultado | Tipo |
| --- | --- | --- |
| `pruebas/tests-v221.mjs` (nueva: A, B, C, D, E y un caso extra, F) | 18 de 18 aprobadas | Todas automatizadas en Chromium sin interfaz, con pestañas reales del mismo dominio. **Simuladas: C1 y C2**: la falla de migración la provoca el entorno de pruebas (una escritura en el store `audio` lanza un error). **A y B no son simuladas**: la pestaña v2.1 que bloquea es real |
| `pruebas/tests-v22.mjs` (43 casos de la v2.2) | 56 de 56 | Igual que en la v2.2 (3 simuladas) |
| `pruebas/tests-v21.mjs` y `pruebas/tests.mjs` | 34 de 34 cada una | Regresión |
| `pruebas/tests-v1.mjs` | Migración desde la v1 aprobada | Regresión |
| Comparación visual v2.2 contra v2.2.1 | 0 píxeles distintos en las 3 vistas y las 3 corridas | — |
| `pruebas/verificar-produccion.py` | Sin código de prueba en `index.html` | — |

Total: 147 aprobadas, 0 fallidas, de las cuales 7 son simuladas. Detalle en `docs/03-MATRIZ-DE-PRUEBAS.md`.

**Lo que no se pudo ejecutar:**
- **El mismo escenario en celulares:** dos pestañas en Safari para iPhone o en Chrome para Android.
- **Un error de migración real:** solo hubo uno simulado.
- **Otros navegadores:** Firefox y Safari para Mac.

**Hallazgo durante las pruebas:** mientras una migración espera, el navegador pone en fila cualquier otra apertura de la base del mismo dominio, aunque sea solo para leer. La primera versión de la prueba se quedó colgada por eso. Las verificaciones de la base se hacen apenas termina la migración, y así quedó documentado en la prueba.

**La corrección no debe darse por aprobada solo por estas pruebas:** falta la verificación en dispositivos reales (`08-COMPATIBILIDAD-MOVIL.md`, más el bloqueo entre pestañas en el celular).

## 4. Qué se conserva de la v2.2

Comparación automática de hashes SHA-256 entre el ZIP de la v2.2 y este proyecto (los manifiestos de hashes no cuentan):

- **33 archivos idénticos a la v2.2** (sin ningún cambio): la app no cambia salvo `index.html`; `logo.jpg`, los audios de prueba, las versiones anteriores y el resto de las pruebas son los mismos.
- **13 archivos modificados:** `README.md`, `docs/00-INFORME-TECNICO-v2.md`, `docs/03-MATRIZ-DE-PRUEBAS.md`, `docs/10-LIMITACIONES-Y-PENDIENTES-v2.2.md`, `index.html`, `pruebas/matriz.py`, `pruebas/resultados-index_html.json`, `pruebas/resultados-v1-hallazgos.json`, `pruebas/resultados-v21.json`, `pruebas/resultados-v22.json`, `pruebas/resultados-visual.json`, `pruebas/resumen.json`, `pruebas/visual.mjs`.
- **5 archivos nuevos:** `anterior/index.v2.2.html`, `docs/07-CAMBIOS-v2.2.1.md`, `docs/diff-v2.2-a-v2.2.1.patch`, `pruebas/resultados-v221.json`, `pruebas/tests-v221.mjs`.
- **Archivos de la v2.2 que faltan:** ninguno.

Todas las funciones de la v2.2 se conservan: los 43 casos de la v2.2 y las suites de regresión de la v2.1 y la v2 vuelven a pasar sobre la v2.2.1, y la interfaz es idéntica píxel por píxel. Lo único que cambia en el comportamiento es lo pedido: mientras la base no está lista, la app espera y avisa en lugar de trabajar en memoria.

<details><summary>Lista de archivos idénticos</summary>

- `anterior/index.v1.html`
- `anterior/index.v2.1.html`
- `anterior/index.v2.html`
- `anterior/informe-tecnico-v1.md`
- `anterior/logo.jpg`
- `docs/01-AUDITORIA-HALLAZGOS.md`
- `docs/02-CAMBIOS.md`
- `docs/04-ARQUITECTURA-SALA-PRO.md`
- `docs/05-ALTERNATIVAS-AUDIO-MOVIL.md`
- `docs/06-PENDIENTES.md`
- `docs/07-CAMBIOS-v2.1.md`
- `docs/07-CAMBIOS-v2.2.md`
- `docs/08-COMPATIBILIDAD-MOVIL.md`
- `docs/09-RELEVAMIENTO-v2.1.md`
- `docs/diff-v2.1-a-v2.2.patch`
- `logo.jpg`
- `pruebas/archivos/PRUEBA_no_es_audio.wav`
- `pruebas/archivos/PRUEBA_stem_bajo_ruidoB.wav`
- `pruebas/archivos/PRUEBA_stem_bateria_ruidoA_invertido.wav`
- `pruebas/archivos/PRUEBA_stem_resto_4s.wav`
- `pruebas/archivos/PRUEBA_stem_resto_menos50ms.wav`
- `pruebas/archivos/PRUEBA_stem_resto_ruidoB_invertido.wav`
- `pruebas/archivos/PRUEBA_stem_voz_ruidoA.wav`
- `pruebas/archivos/PRUEBA_tema_10s_estereo.wav`
- `pruebas/gen.py`
- `pruebas/resultados-produccion.json`
- `pruebas/servidor_pruebas.py`
- `pruebas/tests-v1.mjs`
- `pruebas/tests-v21.mjs`
- `pruebas/tests-v22.mjs`
- `pruebas/tests.mjs`
- `pruebas/verificar-produccion.py`
- `pruebas/visual-compare.py`

</details>
