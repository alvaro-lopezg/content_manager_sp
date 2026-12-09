# Esquema de base de datos (Firestore)

Colecciones: `projects`, `content`, `publications`, más `settings` y `allowedUsers`. Las redes y formatos no son una colección: son la constante `PLATFORMS` en `js/utils/constants.js`.

## projects

Canción, álbum o serie.

| Campo | Tipo | Notas |
|---|---|---|
| name | string | "Un Bolero" |
| code | string | `UN_BOLERO`. Coincide con la carpeta en Drive. Único. |
| type | string | `SINGLE` · `EP` · `ALBUM` · `SERIES` |
| description | string | |
| status | string | `ACTIVE` · `ARCHIVED` |
| createdAt | timestamp | `serverTimestamp()` |
| updatedAt | timestamp | `serverTimestamp()` en cada edición |
| driveFolderId | string | ID de la carpeta del proyecto en Drive (lo pone la sincronización) |
| inDrive | boolean | Siempre `true`; lo que sale de Drive se borra en la sincronización |

Los proyectos los crea la sincronización a partir de las subcarpetas (nombre derivado del código, tipo `SINGLE`). La app no los edita; `type`, `status` y `description` quedan reservados. `code` no se puede cambiar después de crear el proyecto (lo exige la regla de seguridad). La sincronización borra el proyecto cuando su carpeta desaparece de Drive.

## content

Un archivo de Drive. **ID del documento = ID del archivo en Drive.**

| Campo | Tipo | Origen | Notas |
|---|---|---|---|
| name | string | Drive | Parte legible del nombre: `UB_R01_Fragmento_1.mp4` → "Fragmento 1" |
| code | string | Drive | Tokens iniciales en MAYÚSCULAS: `UB_R01`. Vacío si el archivo no sigue la convención |
| fileName | string | Drive | Nombre completo del archivo |
| projectId | string | Drive | Proyecto de la carpeta que lo contiene |
| type | string | Drive | Por subcarpeta: REELS→`REEL`, BTS→`BTS`, PHOTOS→`PHOTO`, COVERS→`COVER` |
| driveFileId | string | Drive | Igual al ID del documento |
| driveUrl | string | Drive | `webViewLink` |
| mimeType | string | Drive | |
| driveModifiedTime | string | Drive | ISO 8601 |
| inDrive | boolean | Sync | Siempre `true`; lo que sale de Drive se borra en la sincronización |
| description | string | App | Notas. Editable |
| status | string | App | `PENDING` (por publicar) · `PUBLISHED` · `DISCARDED`. Editable. Nuevo contenido entra como `PENDING` |
| createdAt, updatedAt | timestamp | | |

## publications

Una pieza en una red. Programar una pieza en 3 redes crea 3 documentos.

| Campo | Tipo | Notas |
|---|---|---|
| contentId | string | ID de `content` (= ID del archivo en Drive). No cambia |
| projectId | string | Proyecto de la pieza. No cambia |
| platform | string | `INSTAGRAM` · `TIKTOK` · `YOUTUBE` · `FACEBOOK`. No cambia |
| format | string | Instagram: `REEL` `POST` `CAROUSEL` `STORY` · TikTok: `VIDEO` `CAROUSEL` · YouTube: `SHORT` `VIDEO` · Facebook: `REEL` `POST` `STORY` |
| status | string | `DRAFT` · `SCHEDULED` · `PUBLISHED` · `CANCELLED` |
| scheduledAt | timestamp \| null | Lugar en el calendario. Obligatorio si `SCHEDULED` o `PUBLISHED` |
| publishedAt | timestamp \| null | Obligatorio si `PUBLISHED`; `null` en otro estado |
| caption | string | Máx. 2200 |
| hashtags | array\<string\> | Máx. 30, cada uno con `#` |
| publicationUrl | string \| null | `https://...`, solo si `PUBLISHED` |
| createdAt, updatedAt | timestamp | |

Desde la app no se borran: se cancelan. La sincronización las borra cuando su archivo desaparece de Drive.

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
projects 1 ── N content 1 ── N publications (una por red)
```

## Índices

Ninguno compuesto. El Planificador hace dos consultas simples: `scheduledAt` en el rango del mes visible, y `status == DRAFT`.
