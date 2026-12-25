# i3dNut Separador v2.2 · Pruebas manuales en celulares

**Estado: ninguna de estas pruebas está hecha.** No hay compatibilidad móvil comprobada. La v2.2 solo se probó en Chromium sin interfaz, en una computadora con Linux (ver `03-MATRIZ-DE-PRUEBAS.md`).

## Cómo abrir la v2.2 en el celular sin publicarla

1. En una computadora en la misma red Wi-Fi, en la carpeta del proyecto: `python3 -m http.server 8000 --bind 0.0.0.0`.
2. En el celular: `http://<IP de la computadora>:8000/index.html`.
3. **Limitación:** fuera de `localhost`, con `http` sin cifrar, algunas funciones del navegador cambian. `navigator.share` y `navigator.storage.persist` piden HTTPS. Para probar compartir y la persistencia hace falta HTTPS, y eso implica publicar o usar un túnel: se decide con tu autorización.
4. Para mirar memoria y errores: en iPhone, Safari en la Mac con Web Inspector (cable USB y "Inspección web" activada en el iPhone). En Android, `chrome://inspect` en la PC (cable USB y depuración USB activada).

## Para cada prueba, anotar

Modelo del celular, versión de iOS o Android, versión del navegador, resultado (bien, mal o no aplica), lo que se vio, y si el navegador recargó la página solo. Una recarga inesperada en iPhone suele ser falta de memoria.

## Lista

| # | Prueba | Pasos | Resultado esperado | Safari en iPhone | Chrome en Android |
| --- | --- | --- | --- | --- | --- |
| M1 | Abre y suena | Abrir la app, tocar ▶ (demo) | Suena la demo; LEDs y VU se mueven | pendiente | pendiente |
| M2 | Modo silencio | Interruptor en silencio, tocar ▶ | En iOS 17 o posterior, debería sonar (`audioSession`). Anotar la versión de iOS | pendiente | no aplica |
| M3 | Gestos | Fader con modo fino, doble toque, perillas, memorias apretando sostenido | Igual que en la v2 | pendiente | pendiente |
| M4 | 4 pistas simultáneas | En la consola remota: `loadStems` con las 4 pistas de `pruebas/archivos` (README, sección 3) y ▶ | Master en silencio (anulación); con Mute en Batería, suena | pendiente | pendiente |
| M5 | 4 pistas largas | Generar 4 WAV de 5 min (`gen.py` o archivos propios) y cargarlos | Abre; anotar tiempo de carga y memoria del Web Inspector | pendiente | pendiente |
| M6 | Archivo grande | Una pista de 100 MB exactos (`gen.py --grandes`) | Abre o muestra "no hay memoria suficiente"; **nunca** recarga sola ni queda a medias | pendiente | pendiente |
| M7 | Más de 100 MB | El archivo de 100 MB + 1 byte | Se rechaza enseguida, diciendo la pista | pendiente | pendiente |
| M8 | Llamada entrante | Con un tema sonando, recibir una llamada; cortar | Al entrar la llamada se pausa con aviso; ▶ retoma desde la misma posición y alineado | pendiente | pendiente |
| M9 | Cambio de aplicación | Sonando, ir a otra app 30 s y volver | Anotar si sigue sonando, si se pausa y si ▶ retoma alineado | pendiente | pendiente |
| M10 | Bloqueo de pantalla | Sonando, bloquear 1 min y desbloquear | Ídem M9 | pendiente | pendiente |
| M11 | Suspensión del navegador | Dejar la app en segundo plano 10 min o más y volver | La mezcla está; si el navegador recargó la página, el tema se puede reabrir con ▶ y la mezcla se conserva | pendiente | pendiente |
| M12 | Recuperación | Después de M8 a M11, Play, Pause, Stop y Seek | Siguen alineadas (si se usan las pistas de anulación, Master en silencio) | pendiente | pendiente |
| M13 | Red lenta | Limitar la red (Ajustes del desarrollador o red 3G) y cargar 4 pistas por URL | Carga o falla al minuto con "no terminó en 60 s", diciendo la pista; el tema anterior intacto | pendiente | pendiente |
| M14 | Sin red a mitad de carga | Activar el modo avión durante una carga por URL | Falla con un mensaje claro; el tema anterior intacto | pendiente | pendiente |
| M15 | Cancelar | `i3dSeparador.cancelarCarga()` durante una carga lenta | "Carga cancelada"; el tema anterior intacto | pendiente | pendiente |
| M16 | Guardado | Mover faders, recargar enseguida | La mezcla queda | pendiente | pendiente |
| M17 | Temas de la v2 o v2.1 en el mismo navegador | Si había temas guardados con una versión anterior en el mismo dominio | Se migran y abren con su mezcla | pendiente | pendiente |
| M18 | Espacio lleno | Celular casi sin espacio, cargar pistas grandes | Aviso "Sin espacio para guardar"; el tema se puede escuchar igual | pendiente | pendiente |
| M19 | Layouts | Vertical, horizontal y cambiar con el tema sonando | Sin cortes de audio; controles completos | pendiente | pendiente |

## Limitaciones que dependen del dispositivo (no se pueden conocer sin probar)

- **Memoria disponible:** iOS y Android no le dicen a la página cuánta memoria hay. Si se acaba, Safari suele recargar la pestaña sin aviso. La app avisa cuando el navegador devuelve un error de memoria, pero si el sistema mata la pestaña, no hay forma de avisar.
- **Segundo plano:** iOS puede suspender el audio de una página web en segundo plano, aun con `audioSession`. El comportamiento cambia según la versión.
- **Frecuencia de muestreo:** el `AudioContext` usa la del dispositivo (en general, 48 kHz en iPhone). Una pista a 44,1 kHz se convierte al decodificar; la sincronía no cambia porque todas pasan por la misma conversión.
- **Latencia de salida:** con auriculares Bluetooth hay retraso respecto de la pantalla. Afecta a todas las pistas por igual, así que no las desalinea.
