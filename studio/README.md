# i3dNut Separador v2.2.2

Consola de mezcla de 4 pistas (Voz, Batería, Bajo y Resto) con Master, pensada como función Pro de i3dNut SALA. Es un prototipo: con un tema propio la separación es **simulada**; con `loadStems()` recibe 4 pistas reales independientes.

**Estado:** la v2.2.2 (corrección de la v2.2.1) no está publicada ni aprobada para producción. Queda pendiente de una auditoría independiente y de pruebas en celulares reales. El artefacto sigue mostrando la v2. No hay conexión con SALA ni con Supabase.

## 1. Contenido

| Ruta | Qué es |
| --- | --- |
| `index.html` | **La aplicación completa** (HTML, CSS y JavaScript en un archivo, sin bibliotecas) |
| `logo.jpg` | Logo. **Indispensable**, en la misma carpeta |
| `SHA256SUMS.txt`, `MD5SUMS.txt` | Manifiesto de hashes de todos los archivos |
| `docs/07-CAMBIOS-v2.2.2.md` | **Corrección v2.2.2** (error de IndexedDB después de un bloqueo): cambio, pruebas reales, simuladas y pendientes |
| `docs/diff-v2.2.1-a-v2.2.2.patch` | Diferencias línea por línea de `index.html` entre la v2.2.1 y la v2.2.2 |
| `docs/07-CAMBIOS-v2.2.1.md` | **Corrección v2.2.1** (IndexedDB bloqueada por otra pestaña): cambios, pruebas reales y simuladas, y qué se conserva de la v2.2 |
| `docs/diff-v2.2-a-v2.2.1.patch` | Diferencias línea por línea de `index.html` entre la v2.2 y la v2.2.1 |
| `docs/07-CAMBIOS-v2.2.md` | Cambios de v2.1 a v2.2 |
| `docs/diff-v2.1-a-v2.2.patch` | Diferencias línea por línea de `index.html` entre la v2.1 y la v2.2 |
| `docs/03-MATRIZ-DE-PRUEBAS.md` | **Resultados de las pruebas**: aprobadas, fallidas, simuladas y pendientes |
| `docs/08-COMPATIBILIDAD-MOVIL.md` | **Pruebas manuales para iPhone y Android** (sin hacer) |
| `docs/10-LIMITACIONES-Y-PENDIENTES-v2.2.md` | **Limitaciones y pendientes** |
| `docs/09-RELEVAMIENTO-v2.1.md` | Cómo funcionaba la v2.1 y qué problemas se encontraron |
| `docs/00-INFORME-TECNICO-v2.md` | Informe técnico completo (actualizado para v2.2) |
| `docs/01`, `02`, `04`, `05`, `06`, `07-CAMBIOS-v2.1` | Historia: auditoría v1, cambios v1 → v2 y v2 → v2.1, arquitectura SALA PRO, alternativas de audio y pendientes de la v2 |
| `pruebas/` | Suites de Playwright, servidor de pruebas, generador de audios, verificación de producción y resultados (`resultados-*.json`) |
| `pruebas/archivos/` | Audios de prueba `PRUEBA_*` (ruido y tonos, no música) |
| `anterior/` | Versiones anteriores sin cambios: `index.v2.2.1.html`, `index.v2.2.html`, `index.v2.1.html`, `index.v2.html` (la del artefacto), `index.v1.html`, `logo.jpg` e `informe-tecnico-v1.md` |

La app no necesita ningún otro archivo. La única dependencia externa son las tipografías de Google Fonts; sin internet se usan las del sistema.

## 2. Ejecutar la aplicación

```bash
cd i3dNut-Separador-v2.2.2
python3 -m http.server 8000
# abrir http://localhost:8000/index.html
```

Con doble clic en `index.html` también abre, pero `loadStems()` con URLs no anda en `file://`. Para abrirla en un celular sin publicarla, ver `docs/08-COMPATIBILIDAD-MOVIL.md`.

## 3. Probar las 4 pistas a mano

Con el servidor del punto 2 corriendo, en la consola del navegador:

```js
const A = '/pruebas/archivos/';
const r = await i3dSeparador.loadStems({
  voz: A + 'PRUEBA_stem_voz_ruidoA.wav',
  bateria: A + 'PRUEBA_stem_bateria_ruidoA_invertido.wav',
  bajo: A + 'PRUEBA_stem_bajo_ruidoB.wav',
  resto: A + 'PRUEBA_stem_resto_ruidoB_invertido.wav'
}, { name: 'PRUEBA anulación', timeoutMs: 60000 });
r;                          // { ok, mensaje, pistas, sincronia }
i3dSeparador.sincronia();   // duraciones, diferencias y último arranque
i3dSeparador.estado();      // modo, posición, cargando, descargasActivas…
i3dSeparador.limites();     // { bytesPorPista: 104857600, tiempoMaximoMs: 60000, toleranciaDuracionS: 0.1 }
```

Con ▶, el Master queda en silencio porque las pistas se anulan de a pares cuando están alineadas a la muestra. Con Mute en Batería, suena. También están `i3dSeparador.cancelarCarga()` y `i3dSeparador.cerrarTema()`.

## 4. Correr las pruebas automáticas

Requisitos: Node.js 18+, Python 3 con `numpy` y `Pillow`, y Playwright con Chromium.

```bash
npm i -D playwright && npx playwright install chromium
# en pruebas/*.mjs, cambiar el import '/opt/npm-tools/node_modules/playwright/index.mjs' por 'playwright'

cd i3dNut-Separador-v2.2.2
python3 pruebas/gen.py pruebas/archivos --grandes   # audios de prueba y 2 WAV de ~100 MB (no van en el ZIP)
python3 -m http.server 8765 &                        # proyecto (puerto fijo en las pruebas)
python3 pruebas/servidor_pruebas.py 8766 &           # casos de descarga: lento, sin respuesta, gzip…

node pruebas/tests-v222.mjs   # corrección v2.2.2: error después de un bloqueo, eventos tardíos, sin escrituras (unos 40 s)
node pruebas/tests-v221.mjs   # corrección v2.2.1: pestaña anterior abierta, error de migración, recuperación (unos 30 s)
node pruebas/tests-v22.mjs    # los 43 casos de la orden v2.2 (unos 4 min: uno espera los 60 s del tiempo máximo)
node pruebas/tests-v21.mjs    # regresión v2.1
node pruebas/tests.mjs        # regresión v2
node pruebas/tests-v1.mjs     # hallazgos de la v1 y migración desde la v1
for i in 1 2 3; do node pruebas/visual.mjs && python3 pruebas/visual-compare.py $([ $i = 1 ] && echo --nuevo); done
python3 pruebas/verificar-produccion.py   # que no haya código de prueba en index.html
python3 pruebas/matriz.py                 # regenera docs/03-MATRIZ-DE-PRUEBAS.md
```

Las pruebas usan un navegador real (Chromium) sin interfaz. Las fallas de audio y de memoria se simulan **desde el script de pruebas**, envolviendo las APIs del navegador; `index.html` no tiene ganchos de prueba.

## 5. Comprobar los archivos

```bash
sha256sum -c SHA256SUMS.txt
md5sum -c MD5SUMS.txt
```
