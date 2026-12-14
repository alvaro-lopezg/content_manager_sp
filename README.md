# Soul in Pill · Content Manager

Aplicación web para organizar el contenido audiovisual de Soul in Pill y planificar su publicación en redes sociales. Los archivos viven en Google Drive; la app guarda en Firebase solo los datos para organizarlos.

URL: https://soul-in-pill-cm.web.app

## Cómo funciona

1. **Drive es la fuente.** Todo el material está en la carpeta `Content_tracker`:
   ```
   Content_tracker/
     UN_BOLERO/                 ← sencillo (MAYÚSCULAS, números y _)
       REELS/  BTS/  PHOTOS/  COVERS/      ← el tipo sale de la carpeta
     ALBUM_DICIEMBRE/           ← álbum: tiene carpetas de canciones
       COVERS/  BTS/            ← contenido del álbum completo (opcional)
       01_INTRO/                ← canción (el número es el orden de la pista)
         REELS/  PHOTOS/
       02_KITCHEN_TALKS/
         REELS/
   ```
   La app detecta sola si un proyecto es sencillo o álbum. Mover archivos entre carpetas no pierde su estado ni sus publicaciones.
2. **Inventario.** El botón "Sincronizar con Drive" lee la carpeta y registra proyectos, canciones y archivos. En un álbum navegas Proyecto › Canción › contenido. Solo lee: nunca modifica Drive. Lo que no sigue la estructura se reporta y no se importa. Lo que se borra de Drive desaparece de la app (y de sus publicaciones) en la siguiente sincronización. Cada pieza tiene un estado: **Por publicar**, **Publicado** o **Descartado**, y notas.
3. **Planificador.** Calendario mensual. Clic en un día para ver lo que tiene o programar en ese día: eliges una o varias piezas (varias = carrusel en Instagram/TikTok o post múltiple en Facebook, en el orden que elijas), una o varias redes (Instagram, TikTok, YouTube, Facebook) con su formato, hora, caption y hashtags. Se crea una publicación por red. En **Avisar a** eliges quién recibe una invitación de Google Calendar (se crea en tu calendario y se actualiza si cambias o cancelas la publicación).
4. **Hoy.** Pensada para el celular: lo que toca publicar hoy y lo atrasado. Cada tarjeta tiene **Abrir en Drive** (en un carrusel, un enlace por archivo, en orden), **Copiar caption** (caption + hashtags) y **Marcar publicada** con el enlace del post.
5. **Publicar.** La app no publica en las redes. Cuando publicas, marcas la publicación como **Publicada** (con el enlace al post) y la pieza pasa sola a **Publicado** en el Inventario.
6. **Historial.** Las publicaciones ya hechas (por post, no por archivo), de la más reciente a la más antigua, agrupadas por mes, con filtro por red y proyecto y el enlace a cada post.
7. **Dashboard.** Proyectos activos, contenido disponible, piezas publicadas, publicaciones del mes y las últimas publicaciones.

**Acceso:** login con Google. Solo entran las cuentas registradas en `allowedUsers`; las reglas de Firestore bloquean al resto.

## Dar acceso a un integrante

| Dónde | Qué | Necesario para |
|---|---|---|
| Firebase → Firestore → `allowedUsers` | Documento con ID = su correo de Google en minúsculas y campo `name` | Entrar a la app |
| Google Cloud → Pantalla de consentimiento → Público → Usuarios de prueba | Su correo | Entrar a la app y dar el permiso de Drive (modo Prueba, máx. 100) |
| Drive → `Content_tracker` → Compartir (Lector) | Su correo | Sincronizar y abrir archivos en Drive |

Para **recibir** invitaciones de Google Calendar no hace falta nada: basta con tener correo. Para **enviarlas** (programar con invitados), la Google Calendar API debe estar habilitada y el permiso `calendar.events` agregado en la Pantalla de consentimiento.

## Ejecutar en local

```bash
python3 -m http.server 8000 --directory public
```

Abrir http://localhost:8000. Usa `localhost`, no `127.0.0.1` (el login de Google solo acepta dominios autorizados). Abrir `index.html` con doble clic no funciona.

## Publicar cambios

```bash
firebase deploy --only hosting     # código de la app
firebase deploy --only firestore   # reglas de seguridad
```

## Estructura

```
firebase.json           Hosting + Firestore
firestore.rules         Reglas de seguridad
public/
  index.html            Layout único (sidebar + navbar + vista)
  css/                  main (tokens), layout, components, pages/
  js/
    app.js              Punto de entrada (login y arranque)
    routes.js           Secciones del menú
    router.js           Router por hash (#/inventory)
    components/         Sidebar, navbar, modal, notificaciones
    firebase/           Inicialización, Auth y Firestore (SDK por CDN)
    drive/              Cliente de la Drive API (solo lectura)
    modules/
      dashboard/        Resumen
      inventory/        Proyectos, contenido y sincronización con Drive
      planner/          Calendario y publicaciones
    utils/              Fechas, constantes, escape HTML
docs/                   Requisitos, arquitectura, esquema, reglas de negocio, roadmap
```

## Documentación

- [Guía para la banda](docs/guia-para-la-banda.md) (corta, sin detalles técnicos)

- [Requisitos](docs/requirements.md)
- [Arquitectura](docs/architecture.md)
- [Esquema de base de datos](docs/database-schema.md)
- [Reglas de negocio](docs/business-rules.md)
- [Roadmap](docs/roadmap.md)
