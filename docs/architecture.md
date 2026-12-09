# Arquitectura

## Stack

| Componente | Tecnología |
|---|---|
| Frontend | HTML5 + CSS3 + JavaScript ES Modules (sin build) |
| Base de datos | Firebase Firestore |
| Autenticación | Firebase Authentication |
| Hosting | Firebase Hosting (carpeta `public/`) |
| Multimedia | Google Drive, leído con la Drive API v3 (solo metadatos, solo con botón) |
| SDK Firebase | Imports ESM desde CDN gstatic (13.4.0), sin npm. La versión aparece solo en `js/firebase/*.js` |

## Single-page app con router por hash

Un solo `index.html` contiene el layout. El router lee `location.hash` (`#/planner`), busca la ruta en `routes.js`, carga su módulo con `import()` y llama a `render(container, route)`.

Por qué no varias páginas HTML: evita duplicar el sidebar, el navbar y la inicialización de Firebase/Auth en cada archivo. Firebase Hosting sirve el hash routing sin configuración extra.

```
index.html
  └─ app.js
       ├─ components/sidebar.js   ← lee routes.js
       ├─ components/navbar.js
       └─ router.js               ← lee routes.js
            └─ modules/<nombre>/<nombre>.js  → render(container, route)
```

## Contrato de módulo

- Cada módulo vive en `js/modules/<nombre>/` y exporta `render(container, route)`.
- Un módulo no importa otro módulo. Lo compartido va a `components/` o `utils/`.
- Acceso a datos solo en `<nombre>-service.js`. La vista no llama a Firestore directamente.

## Capa de datos (a partir de la conexión con Firebase)

```
vista (inventory.js) → service (content-service.js) → firebase/firestore.js → Firestore
```

Los services devuelven objetos planos con fechas como `Date` (convierten `Timestamp.toDate()`), para que las vistas no dependan del SDK.

## Seguridad

- La config web de Firebase no es secreta; la protección real son las Security Rules.
- Login con Google. Las reglas de `firestore.rules` solo dejan leer y escribir a usuarios con un documento en `allowedUsers/{correo}`. Cualquier otra cuenta ve la pantalla "sin acceso" y Firestore la rechaza.
- Las reglas también validan la forma de los datos (campos permitidos, enums, longitudes) y que `code` no cambie.
- Para dar acceso a alguien: crear `allowedUsers/<correo en minúsculas>` en la consola. No hace falta redesplegar.
- Todo texto de usuario se escapa con `escapeHtml()` antes de ir a `innerHTML`.
- Nunca se guardan claves privadas ni service accounts en el repo.

## Integración con Drive

```
inventory.js ─(clic)→ auth.requestDriveAccessToken()   popup de Google con scope drive.metadata.readonly
             └──────→ drive-sync.syncDriveFolder()
                        ├─ drive-api.listFolderChildren()  raíz → proyectos → carpetas de tipo
                        ├─ drive-sync-plan.planSync()      función pura: qué crear/actualizar/marcar
                        └─ writeBatch()                    escrituras en lotes de 400
```

- Sin SDK de Google ni servidor: `fetch` a `https://www.googleapis.com/drive/v3/files` con el token.
- El token se pide solo al sincronizar o al configurar la carpeta, y se guarda en `sessionStorage` unos 50 minutos.
- La sincronización es el único lugar que crea o modifica proyectos. Proyectos y contenido viven en el mismo módulo (Inventario).
- El Dashboard lee `projects` y `content` con su propio servicio de solo lectura (`dashboard-service.js`).

## CSS

- `main.css`: tokens (colores, espacios, radios), reset, tipografía.
- `layout.css`: shell de la app y responsive del sidebar.
- `components.css`: cards, tablas, badges, chips de plataforma, estados vacíos.
- `pages/<pagina>.css`: estilos exclusivos de una sección.
