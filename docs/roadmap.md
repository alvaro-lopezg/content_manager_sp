# Roadmap

| # | Módulo | Estado |
|---|---|---|
| 1 | Application Layout | ✅ |
| 2 | Login + Firestore | ✅ (proyectos sin página propia) |
| 3 | Content Inventory | ✅ Sincronización con Drive probada. Vista por carpetas y estados pendientes de prueba |
| 4 | Publication Planner | Implementado, pendiente de prueba |
| 5 | Dashboard | Implementado con datos reales, pendiente de prueba |
| 6 | Hoy (vista móvil) | Implementado, pendiente de prueba |
| 7 | Historial + publicaciones en Dashboard | Implementado, pendiente de prueba |

Historial de publicaciones: se quitó del alcance en dic 2026 y volvió como fase 7 (por publicación, no por archivo).

Primer MVP completo (dic 2026): login, Inventario sincronizado con la carpeta `Content_tracker` de Drive, Planificador mensual y Dashboard.

## Conexión con Firebase (hecha en el Módulo 2)

Incluye:

- `firebase.json`, `firestore.rules`, `firestore.indexes.json`.
- `js/firebase/firebase-config.js`, `auth.js`, `firestore.js`.
- Pantalla de login con Google; acceso controlado por la colección `allowedUsers`.
- `content`, `publications` y `platforms` quedan en solo lectura en las reglas hasta sus módulos (3 y 4).
