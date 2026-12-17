# Qué pedirle a mi amigo (pruebas en su PC)

Su PC tiene tarjeta gráfica NVIDIA (dijo «GTX 2060»: no existe, será una **GTX 1060** o una **RTX 2060** — preguntarle el modelo exacto).
En la VM de pruebas **no hay GPU**, así que estas pruebas son las únicas que dicen cómo rinde de verdad.

## 1. Preparación
- Descargar e instalar la versión que se le pase (instalador o `.exe`). Si es el `.exe` suelto, ejecutarlo.
- El icono de **P6 Menu** aparece junto al reloj (puede estar en la flecha ^ de iconos ocultos).
- Para ver el menú: **clic en ese icono**. (No hay atajo de teclado a propósito.)
- Para ver los datos técnicos: con el menú delante, pulsar la tecla **D** (sale un panel verde arriba a la izquierda).

## 2. Lo más importante: ¿usa la tarjeta gráfica?
1. Con el menú visible pulsar **D** y hacer una **captura de pantalla** del panel.
   - La línea `gpu:` debe decir algo como `NVIDIA … Direct3D11` y `✓ aceleración por hardware`.
   - Si dice `⚠ POR SOFTWARE`, avisar: hay que cambiar algo.
2. Abrir el **Administrador de tareas** (Ctrl+Mayús+Esc) → pestaña **Procesos** → clic derecho en la cabecera → activar las columnas **GPU** y **Motor de GPU**.
   Buscar «P6 Menu» (o «Microsoft Edge WebView2») y hacer **captura** con el % de CPU y de GPU.
3. Anotar los **fps** que muestra el panel (deben ser ~30) y el CPU del proceso `P6 Menu`.

## 3. Consumo con el menú detrás de otras ventanas
Hacer estas cuatro situaciones, esperar ~20 s en cada una y anotar el % de CPU y GPU de `P6 Menu`:
- a) Menú a la vista, sin nada encima.
- b) Con una ventana normal maximizada encima (p. ej. Firefox).
- c) Con un **juego en pantalla completa**. Debe bajar casi a 0 % (el panel dirá `pausa: SÍ`).
- d) Con la reproducción de música: ¿se mueve el ecualizador y sale la canción?

Importante: ¿**baja los fps del juego** con el menú detrás? (comparar el contador de fps del juego con y sin P6 Menu abierto).

## 4. Comportamiento general
- Al abrir un programa (Steam, Discord, Firefox, Xbox) **aparece por encima** del fondo.
- Hacer clic en el menú **no** lo sube por encima de las demás ventanas.
- La **barra de tareas** se ve siempre completa; el menú no la tapa.
- Los iconos del escritorio: ya no se ven (el menú los tapa). Confirmar que es aceptable.
- Con **dos monitores**: el menú debe quedar en el de la **derecha**. Comprobarlo.
- Probar el botón **⚙** (arriba a la derecha del menú) → ventana de **Preferencias**:
  cambiar fondo (imagen, GIF y un vídeo mp4), ciudad del clima, idioma y los programas favoritos con «Examinar…».
- Activar **Iniciar con Windows**, reiniciar el PC y comprobar que arranca solo, **sin tapar** el escritorio ni robar el foco.
- Desinstalar y comprobar que desaparece (también del inicio automático).

## 5. Qué devolver
- Capturas: panel `D` (GPU), Administrador de tareas con GPU, y cualquier cosa rara.
- Modelo exacto de la tarjeta gráfica y versión del driver NVIDIA.
- Si algo falla: qué hizo, qué esperaba, qué pasó. Si el programa dice «no se pudo iniciar», captura del mensaje.
