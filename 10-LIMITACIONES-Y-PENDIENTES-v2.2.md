# i3dNut Separador v2.2 · Limitaciones y pruebas pendientes

Reemplaza a `06-PENDIENTES.md` (v2), que queda como historia.

## Pruebas pendientes

| Pendiente | Por qué falta | Dónde está el detalle |
| --- | --- | --- |
| Todo en Safari para iPhone y en Chrome para Android | No hay dispositivos en el entorno de trabajo | `08-COMPATIBILIDAD-MOVIL.md` (19 pruebas) |
| Safari en Mac y Firefox | No se corrieron | Las suites de `pruebas/` se pueden correr con Playwright WebKit o Firefox |
| Llamada real, cambio de app, bloqueo y suspensión | Solo se simuló la suspensión del `AudioContext` | M8 a M12 |
| Memoria real con 4 pistas largas | Medido solo en Chromium en PC | M5 y M6 |
| Error de memoria real | Simulado con un `RangeError` inyectado en la prueba 22 | M6 |
| Falla real de una fuente de audio | Simulada cortando la fuente; no se conoce forma de provocarla de verdad | — |
| Cuota de IndexedDB llena | No se pudo provocar | M18 |
| Compartir con el menú del sistema | Necesita HTTPS y un celular | `08`, cómo abrir |
| VoiceOver o TalkBack | Solo se revisaron los atributos ARIA | — |

## Limitaciones conocidas

| # | Limitación | Severidad | Comentario |
| --- | --- | --- | --- |
| L1 | **Memoria de los celulares desconocida** | Alta | `LIM.dec` (600 MB decodificados) sigue siendo provisional. No se fijó ningún tope nuevo: hay que medirlo (M5 y M6) |
| L2 | Si el sistema mata la pestaña por falta de memoria, la app no puede avisar | Media | La mezcla queda guardada (incluido el respaldo en `localStorage`) |
| L3 | Copia transitoria al decodificar un archivo nuevo (todavía no guardado) | Baja | Pico de +1 archivo durante la decodificación de **esa** pista (ahora de a una). Evitarlo implicaría guardar antes de saber si el audio sirve |
| L4 | Al cambiar de tema, el anterior sigue decodificado hasta que el nuevo esté listo | Media | Es a propósito: si la carga nueva falla, el anterior sigue intacto. Pico: dos temas a la vez |
| L5 | La decodificación de a una pista puede ser más lenta que en paralelo | Baja | No se midió la diferencia. Hay que medirla en el celular con pistas largas (M5) |
| L6 | Después de migrar la base a la versión 2, una versión anterior en el mismo dominio no puede abrirla | Media | Solo afecta si se usan dos versiones en el mismo navegador y dominio. (v2.2.1) Si una pestaña anterior está abierta cuando se abre la nueva, la nueva espera con un aviso y no abre ni guarda nada hasta que se cierre la anterior. La versión anterior no se puede corregir: si se abre después, no puede abrir la base (comportamiento propio de la v2.1) |
| L13 | (v2.2.1) Mientras la migración espera, la app no deja abrir ni siquiera la demo | Baja | Es a propósito: abrir un tema implica guardar su mezcla, y no se escribe nada hasta tener la base definitiva |
| L14 | (v2.2.1) Si la migración falla, la app queda sin poder guardar hasta recargar | Media | La base vuelve entera a como estaba. El aviso pide recargar; si la falla se repite, hace falta diagnosticarla en el dispositivo |
| L7 | El tiempo máximo cubre la descarga, no la decodificación | Baja | `decodeAudioData` no se puede cancelar; una carga reemplazada se descarta entre pista y pista |
| L8 | Tolerancia de duración de 0,1 s provisional | Baja | Ajustarla con las pistas reales del proveedor |
| L9 | En segundo plano en iOS el audio puede suspenderse | Media | La app pausa y avisa al detectarlo. Probar M9 a M11 |
| L10 | `.i3dnut` con audio en base64 (+33 %) | Baja | Para SALA PRO conviene compartir una referencia en lugar del audio |
| L11 | Demo no determinista y sintetizada en cada apertura | Baja | — |
| L12 | Separación de un tema propio: sigue simulada | — | Por diseño, hasta integrar el proveedor |

## Fuera de alcance (necesita tu autorización)

La integración con SALA PRO y el proveedor (`04-ARQUITECTURA-SALA-PRO.md`), publicar, HTTPS para probar en el celular, y la Etapa 1 de seguridad de SALA que sigue pendiente (filtro de `mp-webhook` y limpieza diaria).
