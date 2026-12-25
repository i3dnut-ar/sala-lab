# i3dNut Separador · Cuatro pistas de audio en celulares: consumo y alternativas

**Importante:** los números de este documento son **cálculos**, no mediciones en un celular. Para medirlos hace falta Safari Web Inspector conectado a un iPhone (ver pendientes).

## 1. Cómo se usa la memoria hoy (v2)

Web Audio decodifica cada archivo completo a un `AudioBuffer` en **Float32**: 4 bytes por muestra y por canal, a la frecuencia del `AudioContext` (en iPhone suele ser 48 kHz; depende del dispositivo y no se midió).

| Formato decodificado | Por minuto | 4 min | 5 min | 6 min |
| --- | --- | --- | --- | --- |
| 1 pista estéreo, 44,1 kHz | 21,2 MB | 84,7 MB | 105,8 MB | 127,0 MB |
| 1 pista estéreo, 48 kHz | 23,0 MB | 92,2 MB | 115,2 MB | 138,2 MB |
| **4 pistas estéreo, 48 kHz** | 92,2 MB | **368,6 MB** | **460,8 MB** | **553,0 MB** |
| 4 pistas mono, 48 kHz | 46,1 MB | 184,3 MB | 230,4 MB | 276,5 MB |

A eso se suman:
- **Los archivos comprimidos**, que se conservan para guardarlos en IndexedDB y compartirlos: un MP3 de 256 kbps son ~1,9 MB por minuto; un WAV, ~10,6 MB por minuto. Con 4 pistas WAV de 5 min, ~212 MB más.
- **Una copia temporal** durante la decodificación (`bytes.slice(0)`), porque `decodeAudioData` consume el buffer que recibe.
- **Al cambiar de tema**, el anterior sigue en memoria hasta que el nuevo termina de decodificarse (así un error no deja la consola vacía). Pico: los dos temas juntos.

Modo simulado actual (un archivo): los 4 canales **comparten un solo buffer**, así que un tema de 5 min a 48 kHz ocupa ~115 MB más el archivo.

Límites provisionales de la v2 (`LIM`): 100 MB por archivo, 15 min y 2 canales por pista, y **600 MB en total decodificados**, o sea ~6,5 min con 4 pistas estéreo a 48 kHz. Si se supera, el tema no abre y aparece un aviso.

**Qué pasa en el iPhone si falta memoria:** Safari no avisa a la página; recarga la pestaña ("Esta página se recargó porque había un problema"). Cuánto aguanta depende del modelo y de lo que haya abierto. No hay un número público confiable, por eso hay que medir.

## 2. Reproducción sincronizada (cómo está hecha)

- Todas las fuentes se programan con `start(cuando, posición)` para el **mismo** `cuando = ac.currentTime + 0,05 s`, sobre el reloj de audio. Es exacto a la muestra.
- Pausa, búsqueda y reanudar recrean las 4 fuentes con un nuevo `cuando` común.
- Verificado con la prueba de anulación (12): Voz = ruido A y Batería = −A; Bajo = B y Resto = −B. Si hubiera un solo sample de diferencia, el master sonaría fuerte. Medido: master ≤ −97,8 dBFS al reproducir, después de pausar y reanudar, y después de buscar.

## 3. Alternativas

| # | Alternativa | RAM con 4 × 5 min | Sincronía | Compatibilidad móvil | Complejidad | Ventajas | Limitaciones |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | **AudioBuffer completo** (actual) | ~461 MB (estéreo, 48 kHz) | Exacta a la muestra | Total (Web Audio básico) | Ya está | Simple, búsqueda instantánea, EQ y medición sin cambios | Mucha RAM con temas largos; decodificar 4 pistas tarda varios segundos |
| A+ | A, **soltando el tema anterior antes de decodificar** | Sin el pico doble | Exacta | Total | Baja | Evita el peor caso de memoria | Si el tema nuevo falla, la consola queda vacía hasta reabrir el anterior desde la base (la sesión no se pierde) |
| B | A con **`AudioContext` a 32 kHz** | ~307 MB | Exacta | `sampleRate` en el constructor: soporte en Safari **a verificar** | Baja | −33 % de RAM sin cambiar la arquitectura | Corta agudos por encima de ~16 kHz: se nota en platillos. Cambia la frecuencia de toda la app |
| C | A con **pistas mono** para bajo y voz (batería y resto en estéreo) | ~346 MB | Exacta | Total | Media (el servidor tiene que entregar mono, o convertir en el celular) | −25 % de RAM; el bajo y la voz casi siempre están al centro | Pierde la imagen estéreo de esas pistas (reverbs, dobles) |
| D | **4 elementos `<audio>`** + `MediaElementAudioSourceNode` | Muy baja (streaming) | **No exacta:** cada elemento tiene su reloj; desfasajes de decenas de ms y peores al buscar | iOS limita y pausa elementos de medios; comportamiento variable | Media | RAM mínima, arranque inmediato | Flameo audible entre batería y bajo; la prueba de anulación no pasaría. **No recomendada** |
| E | **Decodificación por bloques** (por ejemplo, de 20–30 s) con fuentes encadenadas en el reloj de audio | ~2–3 bloques × 4 pistas: < 60 MB | Exacta si los bloques se programan bien | Web Audio básico; con `AudioDecoder` (WebCodecs) es más simple, pero su soporte para audio en Safari está **a verificar** | Alta | RAM baja y estable, temas largos sin problema | Hay que cortar los archivos en el servidor (o hacer un demuxer); búsquedas con espera; más código para probar |
| F | **AudioWorklet** que lee PCM de bloques | Baja | Exacta | AudioWorklet: Safari 14.1+ | Muy alta | Control total (y base para velocidad o tono en el futuro) | Es casi escribir un motor de audio |
| G | **Mezclas hechas en el servidor** (por ejemplo, "todo menos batería") | Como un solo tema | Exacta | Total | Media en el servidor | RAM de un tema simple | Se pierde la mezcla libre (faders, paneo y EQ por pista), que es la esencia del producto. No sirve como solución general |

## 4. Recomendación

1. **Ahora:** quedarse con **A**, que ya está y está probada, con los límites provisionales.
2. **Antes de lanzar:** medir en el iPhone más viejo que quieras soportar: 4 pistas de 4, 5 y 6 min. Con esos datos, ajustar `LIM.dec`.
3. **Si la medición da justa:** sumar **A+** (es poco código) y pedir **MP3 o AAC al proveedor**, para que el archivo comprimido que se guarda pese menos.
4. **Solo si hace falta para temas largos:** **E**. Se puede hacer sin tocar la consola, porque está detrás de `TRK[i]` y `start()`.
5. **No** usar D.

## 5. Tiempos de decodificación

Tampoco se midieron en celular. En la PC de prueba, 4 WAV de 8 s se decodifican en mucho menos de un segundo. En un iPhone, 4 MP3 de 5 min pueden tardar varios segundos: conviene mostrar el progreso real de la descarga y la decodificación en el panel `#prog`, en lugar de `fakeSplit`.
