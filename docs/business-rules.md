# Reglas de negocio

## Estados del contenido

| Estado | Significado |
|---|---|
| PENDING | Por publicar |
| PUBLISHED | Publicado |
| DISCARDED | Descartado (no se va a usar) |

Se puede marcar a mano en el Inventario, y el Planificador lo actualiza solo:
- Cuando una publicación pasa a Publicada, sus piezas pasan a **Publicado** (con la primera red basta; en un carrusel, todas sus piezas).
- Si ninguna publicación de la pieza queda Publicada y la pieza estaba en Publicado, vuelve a **Por publicar**.
- Descartado solo cambia si una de sus publicaciones se marca Publicada.

Valores anteriores (`READY`, `ARCHIVED`) se leen como Por publicar / Descartado, y la siguiente sincronización los reescribe.

## Estados de publicación

| Estado | Significado |
|---|---|
| DRAFT | Borrador (puede no tener fecha) |
| SCHEDULED | Tiene fecha y hora |
| PUBLISHED | Ya fue publicada |
| CANCELLED | Cancelada |

## Reglas de publicaciones

1. Una publicación = una o varias piezas en una red con un formato válido para esa red. Programar en varias redes crea una publicación por red.
1b. Varias piezas en una publicación (carrusel): solo Instagram Carrusel, TikTok Carrusel y Facebook Post; de 1 a 20 piezas, todas del mismo proyecto, en el orden elegido. YouTube no admite varias.
2. Cada publicación tiene su propio estado, fecha, caption y hashtags. Publicar en Instagram no cambia TikTok.
3. `SCHEDULED` exige fecha y hora. `PUBLISHED` exige fecha de publicación; si no tenía fecha programada, se usa esa.
4. Solo se programan piezas que siguen en Drive y no están descartadas. Una pieza ya publicada se puede programar en otra red.
5. Una publicación programada con fecha pasada no se marca publicada sola: se marca a mano.
6. Piezas, proyecto y red de una publicación no cambian después de crearla (salvo que la sincronización quite un archivo borrado). Se pueden cancelar (quedan en el registro) o eliminar desde la ventana de la publicación, con confirmación. Eliminar no se puede deshacer y recalcula el estado de sus piezas: si era la única publicada, la pieza vuelve a Por publicar. La sincronización también las borra (ver regla 7 de Drive).
7. La app no publica en las redes; solo planifica y registra.

## Sincronización con Drive

1. Solo ocurre al presionar "Sincronizar con Drive". La app solo lee; nunca modifica Drive.
1b. La carpeta raíz siempre es la llamada `Content_tracker`. La cuenta con la que entras debe tener acceso a ella (dueña, compartida o unidad compartida). Si ve cero o más de una, la sincronización se detiene con un mensaje.
2. Cada subcarpeta de la raíz con nombre válido (`^[A-Z0-9_]{2,40}$`) es un proyecto. Si ya existe un proyecto con ese código, se vincula; si no, se crea.
3. Dentro de cada proyecto solo se leen REELS, BTS, PHOTOS y COVERS (sin importar mayúsculas). Solo se importan los archivos directamente dentro de ellas.
4. Lo que no sigue la convención se reporta como advertencia y no se importa.
5. Sincronizar dos veces sin cambios en Drive no escribe nada.
6. Si un archivo se mueve o renombra en Drive, se actualiza su registro (conserva descripción, estado y publicaciones).
7. Si un archivo o carpeta desaparece de Drive, la siguiente sincronización lo borra de la app. Las publicaciones pierden ese archivo; una publicación sin archivos se borra (también las publicadas). Si la carpeta raíz aparece sin ningún proyecto, la sincronización se detiene y no borra nada.

## Convención de Google Drive

```
Sencillo: Content_tracker/<PROJECT_CODE>/<REELS|BTS|PHOTOS|COVERS>/<archivo>
Álbum:    Content_tracker/<PROJECT_CODE>/<SONG_CODE>/<REELS|BTS|PHOTOS|COVERS>/<archivo>
          Content_tracker/<PROJECT_CODE>/<REELS|BTS|PHOTOS|COVERS>/<archivo>   (contenido del álbum completo)
```

- Un proyecto es **álbum** si tiene al menos una carpeta de canción; si no, es **sencillo**. Se detecta en cada sincronización.
- Carpeta de canción: nombre en MAYÚSCULAS, números y `_` (igual que un proyecto) que está **vacía** o contiene al menos una carpeta de tipo. Las canciones vacías se listan igual (se guardan en `projects.songs`). Una carpeta con nombre válido que tiene archivos u otras carpetas pero ninguna carpeta de tipo se reporta como advertencia y no convierte el proyecto en álbum. Ojo: una carpeta vacía con nombre válido en un sencillo (por ejemplo `VIDEOS/`) lo convierte en álbum.
- Si la carpeta de la canción empieza con número (`01_INTRO`), es el número de pista: se muestra "01 · Intro" y ordena las canciones.
- Dentro de una canción solo valen carpetas de tipo; archivos sueltos u otras carpetas se reportan como advertencia.
- Mover un archivo entre canciones, o de un sencillo a una canción, conserva su estado, notas y publicaciones (el ID de Drive no cambia).

Ejemplos de archivo: `UB_R01_Fragmento_1.mp4`, `UB_BTS_01.mp4`, `UB_PH_01.jpg`, `UB_COVER.jpg`.

## Google Calendar

1. Al programar o editar una publicación se eligen invitados: miembros de la banda (`allowedUsers`) y otros correos. Por defecto, los de la última vez (la primera vez, todos).
2. Hay un evento mientras la publicación tiene fecha, está Programada o Publicada y tiene invitados. Una publicación por red = un evento por red.
3. El evento se crea en el Google Calendar de quien programa (organizador). Google envía la invitación por correo a cada invitado, y los cambios y cancelaciones.
4. Cambiar fecha, caption o invitados actualiza el evento. Marcar Publicada le agrega ✅ al título. Cancelar, quitar la fecha, quitar todos los invitados o eliminar la publicación borra el evento.
5. Solo el organizador puede cambiar el evento. Si otra persona edita la publicación, se guarda en la app y se le avisa que Calendar no cambió.
6. La publicación siempre se guarda primero. Si Calendar falla (permiso, red), se avisa; guardar de nuevo lo reintenta.
7. Las publicaciones que borra la sincronización con Drive no borran su evento de Calendar.
