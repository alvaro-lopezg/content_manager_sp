# Esquema de base de datos (Firestore)

Colecciones: `projects`, `content`, `publications`, más `settings` y `allowedUsers`. Las redes y formatos no son una colección: son la constante `PLATFORMS` en `js/utils/constants.js`.

## projects

Un sencillo o un álbum: una carpeta dentro de `Content_tracker`.

| Campo | Tipo | Notas |
|---|---|---|
| name | string | "Un Bolero" |
| code | string | `UN_BOLERO`. Coincide con la carpeta en Drive. Único. |
| type | string | `SINGLE` · `ALBUM`. Lo pone la sincronización: `ALBUM` si la carpeta tiene subcarpetas de canciones (las reglas aceptan también `EP` y `SERIES`, sin uso) |
| songs | array\<map\> | Solo álbumes: carpetas de canciones en orden de pista, `{ code, name, folderId }`. Incluye canciones vacías. Lo escribe la sincronización |
| description | string | |
| status | string | `ACTIVE` · `ARCHIVED` |
| createdAt | timestamp | `serverTimestamp()` |
| updatedAt | timestamp | `serverTimestamp()` en cada edición |
| driveFolderId | string | ID de la carpeta del proyecto en Drive (lo pone la sincronización) |
| inDrive | boolean | Siempre `true`; lo que sale de Drive se borra en la sincronización |

Los proyectos los crea la sincronización a partir de las subcarpetas (nombre derivado del código; tipo detectado en cada sincronización). La app no los edita; `status` y `description` quedan reservados. `code` no se puede cambiar después de crear el proyecto (lo exige la regla de seguridad). La sincronización borra el proyecto cuando su carpeta desaparece de Drive.

## content

Un archivo de Drive. **ID del documento = ID del archivo en Drive.**

| Campo | Tipo | Origen | Notas |
|---|---|---|---|
| name | string | Drive | Parte legible del nombre: `UB_R01_Fragmento_1.mp4` → "Fragmento 1" |
| code | string | Drive | Tokens iniciales en MAYÚSCULAS: `UB_R01`. Vacío si el archivo no sigue la convención |
| fileName | string | Drive | Nombre completo del archivo |
| projectId | string | Drive | Proyecto de la carpeta que lo contiene |
| type | string | Drive | Por subcarpeta: REELS→`REEL`, BTS→`BTS`, PHOTOS→`PHOTO`, COVERS→`COVER` |
| songCode | string | Drive | Carpeta de la canción dentro de un álbum (`01_INTRO`). `''` en sencillos y en contenido del álbum completo |
| songName | string | Drive | Nombre legible de la canción sin el número de pista: `01_INTRO` → "Intro". Se muestra como "01 · Intro" |
| songFolderId | string | Drive | ID de la carpeta de la canción en Drive. `''` si no hay canción |
| driveFileId | string | Drive | Igual al ID del documento |
| driveUrl | string | Drive | `webViewLink` |
| mimeType | string | Drive | |
| driveModifiedTime | string | Drive | ISO 8601 |
| inDrive | boolean | Sync | Siempre `true`; lo que sale de Drive se borra en la sincronización |
| description | string | App | Notas. Editable |
| status | string | App | `PENDING` (por publicar) · `PUBLISHED` · `DISCARDED`. Editable. Nuevo contenido entra como `PENDING` |
| createdAt, updatedAt | timestamp | | |

## publications

Una o varias piezas (carrusel) en una red. Programar en 3 redes crea 3 documentos.

| Campo | Tipo | Notas |
|---|---|---|
| contentIds | array\<string\> | IDs de `content` (= IDs de archivo en Drive) en el orden del carrusel. 1 a 20, todas del mismo proyecto. Más de una solo con Instagram/TikTok `CAROUSEL` o Facebook `POST`. Solo puede perder elementos (la sincronización quita archivos borrados). Documentos anteriores tenían `contentId` (string); el Planificador los convierte a `contentIds: [contentId]` al abrirse |
| projectId | string | Proyecto de la pieza. No cambia |
| platform | string | `INSTAGRAM` · `TIKTOK` · `YOUTUBE` · `FACEBOOK`. No cambia |
| format | string | Instagram: `REEL` `POST` `CAROUSEL` `STORY` · TikTok: `VIDEO` `CAROUSEL` · YouTube: `SHORT` `VIDEO` · Facebook: `REEL` `POST` `STORY` |
| status | string | `DRAFT` · `SCHEDULED` · `PUBLISHED` · `CANCELLED` |
| scheduledAt | timestamp \| null | Lugar en el calendario. Obligatorio si `SCHEDULED` o `PUBLISHED` |
| publishedAt | timestamp \| null | Obligatorio si `PUBLISHED`; `null` en otro estado |
| caption | string | Máx. 2200 |
| hashtags | array\<string\> | Máx. 30, cada uno con `#` |
| publicationUrl | string \| null | `https://...`, solo si `PUBLISHED` |
| notifyEmails | array\<string\> | Invitados de Google Calendar (máx. 20, minúsculas). `[]` = sin evento |
| calendarEventId | string \| null | ID del evento en Google Calendar |
| calendarOwner | string \| null | Correo de quien creó el evento (en su calendario principal). Solo esa persona puede cambiarlo |
| createdAt, updatedAt | timestamp | |

Desde la app se cancelan o se eliminan (con confirmación; recalcula el estado de sus piezas). La sincronización quita de `contentIds` los archivos que desaparecen de Drive y borra la publicación si no le queda ninguno.

## settings

Documento único `settings/drive`. Lo escribe cada sincronización; la carpeta no se configura a mano (siempre es `Content_tracker`).

| Campo | Tipo | Notas |
|---|---|---|
| rootFolderId | string | ID de la carpeta raíz en Drive |
| rootFolderName | string | Nombre de la carpeta, para mostrarlo |
| lastSyncAt | timestamp \| null | Última sincronización |
| updatedAt | timestamp | |

## allowedUsers

Lista de acceso, administrada a mano desde la consola de Firebase. La app no escribe aquí.

| Campo | Tipo | Notas |
|---|---|---|
| (ID del documento) | | Correo de la cuenta de Google, en minúsculas |
| name | string | Nombre del integrante |

Cada usuario solo puede leer su propio documento.

## Relaciones

```
projects 1 ── N content N ── N publications (una por red; un carrusel agrupa varias piezas)
```

## Índices

`allowedUsers` se puede listar (miembros, para elegir invitados). Ninguno compuesto. Consultas simples: `scheduledAt` en un rango (mes visible, hoy), `status ==` (borradores, programadas), `contentIds array-contains` (estado de una pieza) y `contentId != null` (conversión de documentos anteriores).
