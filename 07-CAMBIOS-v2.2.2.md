# i3dNut Separador · Corrección v2.2.2 (error de IndexedDB después de un bloqueo)

**Base:** v2.2.1 tal como se entregó (`anterior/index.v2.2.1.html`, SHA-256 `86415c16cdf10c9e4c89ea7cece71d601254cbdebfd509f355a096ed298e3aaa`).
**Resultado:** `index.html` v2.2.2 (`i3dSeparador.version = '2.2.2-prototipo'`). Diferencias completas en `docs/diff-v2.2.1-a-v2.2.2.patch` (37 líneas).
**Estado:** no aprobada para producción; queda pendiente de auditoría independiente y de pruebas en dispositivos. No se tocaron el artefacto, SALA, Supabase ni producción, y no se publicó nada.

## 1. El caso

En la v2.2.1, si la apertura quedaba **bloqueada** y después llegaba un **error genérico** (sin migración en curso), la app lo clasificaba como `sin-indexeddb` y habilitaba la memoria temporal (MEMDB). Se reprodujo en la v2.2.1 con la prueba 2c: termina en `sin-indexeddb` y deja abrir, cargar e importar temas en memoria.

## 2. Cambio (solo dentro de `idbOpen()`, más el número de versión)

- `wasBlocked = false`. `onblocked` lo pone en `true` y mantiene el estado `bloqueada`; un `onblocked` duplicado no vuelve a dispararlo.
- `onerror` con `wasBlocked === true` → **`error`**, nunca `sin-indexeddb`. Los datos quedan como estaban y siguen bloqueadas la lectura, la escritura, la apertura y el borrado (mismas compuertas de la v2.2.1).
- `resuelto`: apenas `onsuccess` u `onerror` deciden, cualquier evento posterior (tardío o duplicado) se ignora. Si es un `onsuccess`, la conexión tardía se cierra sin usarse.
- Sin cambios para IndexedDB realmente no disponible desde el inicio (`indexedDB` inexistente, o `open()` que falla en el acto o con un error sin bloqueo ni datos): sigue siendo `sin-indexeddb` con MEMDB.
- **Sin cambios** en la interfaz, el audio, el mixer, la carga de pistas, el formato de almacenamiento ni las estructuras de datos.

## 3. Pruebas nuevas (`pruebas/tests-v222.mjs`): 19 de 19 aprobadas

| # | Escenario pedido | IDs | Tipo | Resultado |
| --- | --- | --- | --- | --- |
| 1 | `onblocked` → cierre de la pestaña anterior → `onsuccess`: `lista` | 1a, 1b | **Real** (dos pestañas reales y la base real) | `bloqueada` y luego `lista`; **0 escrituras en IndexedDB durante el bloqueo**, aun intentando todas las operaciones; escrituras recién después de `lista`; todos los temas y audios migrados |
| 2 | `onblocked` → `onerror` genérico: `error`, nunca `sin-indexeddb` | 2a, 2b, 2c | **Simulada** (solicitud de apertura controlada por el entorno de pruebas) | `bloqueada` → `error`; nada se abre ni se guarda en memoria; 0 transacciones. 2c: la v2.2.1 terminaba en `sin-indexeddb` |
| 3 | `onerror` sin bloqueo previo y sin IndexedDB: MEMDB permitido | 3a, 3b | **Simulada** (se quita `indexedDB`, o solicitud controlada) | `sin-indexeddb`, la app funciona en memoria y no se toca IndexedDB |
| 4 | Error durante la migración: datos conservados y reintento | 4a, 4b (simuladas), 4c (real) | Falla **simulada**; reintento **real** | `error` con 0 escrituras después del error; la base sigue en versión 1 idéntica; al reintentar migra completa |
| 5 | Eventos tardíos: no reactivan conexiones ni habilitan escrituras | 5a a 5d (simuladas), 5e (real) | Mixto | Éxito tardío después de `error` o de `sin-indexeddb`: la conexión se cierra y no se usa (0 transacciones). Duplicados después de `lista`: sin efecto. 5e: con la conexión invalidada por otra pestaña real, 0 escrituras |

Las escrituras se verifican contando, desde el entorno de pruebas, las transacciones `readwrite` y las llamadas a `put`, `add`, `delete` y `clear` de IndexedDB. No alcanza con mirar solo el estado final.

## 4. Resumen de todas las pruebas

| Categoría | Cantidad | Detalle |
| --- | --- | --- |
| **Automatizadas ejecutadas** | **166** (166 aprobadas, 0 fallidas) | Todas en Chromium 158 sin interfaz (Playwright, Linux): nuevas v2.2.2 (19), v2.2.1 (18), v2.2 (56), regresión v2.1 (34) y v2 (34), migración desde v1 (1), escaneo de producción (1) y comparación visual (3) |
| …de ellas, **reales de navegador** | 147 | Sin inyección de fallas: base IndexedDB real, pestañas reales, audio real |
| …de ellas, **simuladas** | 19 | La falla o el orden de eventos lo provoca el entorno de pruebas: 12 de la v2.2.2, 2 de la v2.2.1, 3 de la v2.2 y 2 de la v2.1 |
| **Manuales en navegador** | 0 | No se hicieron |
| **Pendientes en dispositivos** | Todas las de `08-COMPATIBILIDAD-MOVIL.md`, más el bloqueo entre pestañas en Safari para iPhone y Chrome para Android | No hay dispositivos en el entorno de trabajo. Tampoco se corrió en Safari para Mac ni en Firefox |

La comparación visual contra la v2.2.1 dio 0 píxeles distintos en una de las tres corridas. En las otras dos, las diferencias son iguales al ruido de render que aparece entre dos capturas de una misma versión. El escaneo de producción no encontró código de prueba en `index.html`. Detalle completo en `docs/03-MATRIZ-DE-PRUEBAS.md`.

**Límite de las simulaciones:** un "error genérico después de un bloqueo" no se pudo provocar con el navegador real. Por eso el escenario 2 se verificó con una solicitud controlada. Que el código maneje ese orden de eventos está probado; que un navegador real lo produzca, y en qué circunstancias, no.

## 5. Qué se conserva de la v2.2.1

Comparación automática de hashes SHA-256 entre el ZIP de la v2.2.1 y este proyecto (los manifiestos de hashes no cuentan):

- **38 archivos idénticos a la v2.2.1**, entre ellos `logo.jpg`, los audios de prueba, las versiones anteriores y las suites de pruebas anteriores.
- **13 archivos modificados:** `README.md`, `docs/00-INFORME-TECNICO-v2.md`, `docs/03-MATRIZ-DE-PRUEBAS.md`, `index.html`, `pruebas/matriz.py`, `pruebas/resultados-index_html.json`, `pruebas/resultados-v1-hallazgos.json`, `pruebas/resultados-v21.json`, `pruebas/resultados-v22.json`, `pruebas/resultados-v221.json`, `pruebas/resultados-visual.json`, `pruebas/resumen.json`, `pruebas/visual.mjs`. En `index.html` cambian solo `idbOpen()` y el número de versión; los demás son documentación, resultados de pruebas o configuración de pruebas.
- **5 archivos nuevos:** `anterior/index.v2.2.1.html`, `docs/07-CAMBIOS-v2.2.2.md`, `docs/diff-v2.2.1-a-v2.2.2.patch`, `pruebas/resultados-v222.json`, `pruebas/tests-v222.mjs`.
- **Archivos de la v2.2.1 que faltan:** ninguno.

Todas las suites anteriores vuelven a pasar sobre la v2.2.2 (v2.2.1: 18 de 18; v2.2: 56 de 56; v2.1: 34 de 34; v2: 34 de 34; migración desde v1), y la interfaz no tiene diferencias propias.
