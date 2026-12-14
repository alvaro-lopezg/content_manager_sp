# Requisitos

## Objetivo

Aplicación web personal para administrar, organizar y planificar el contenido audiovisual de Soul in Pill. Google Drive guarda los archivos; Firebase guarda los metadatos. La app es el centro de control.

## La app debe permitir

- Saber qué material hay disponible.
- Organizar el contenido por canción o proyecto.
- Consultar qué contenido ya se publicó.
- Planificar publicaciones futuras.
- Administrar publicaciones en varias redes sociales.
- Consultar el historial de publicaciones.
- Controlar fechas, captions, hashtags y enlaces.

## Módulos

| # | Módulo | Alcance |
|---|--------|---------|
| 1 | Application Layout | Sidebar, navegación, responsive, tema oscuro. |
| 2 | Login + datos | Login con Google, `allowedUsers`, Firestore con reglas de seguridad. Los proyectos no tienen página propia. |
| 3 | Content Inventory | Sincronizar con la carpeta `Content_tracker` de Drive (botón). Vista en dos niveles: carpetas de proyecto → contenido por tipo. Clic en una pieza: estado (Por publicar / Publicado / Descartado) y notas. Solo lista; no se editan proyectos. |
| 4 | Publication Planner | Calendario mensual: clic en un día para ver lo que tiene y programar en ese día. Programar una pieza en varias redes (una publicación por red, con formato), fecha, caption, hashtags. Marcar Publicada actualiza la pieza a Publicado. |
| 5 | Dashboard | Proyectos activos (carpetas en Drive), contenido disponible (por publicar) y contenido publicado. |
| 6 | Hoy | Vista para el celular con las publicaciones de hoy y las atrasadas (programadas en días anteriores y sin marcar). Abrir el archivo en Drive, copiar caption + hashtags y marcar publicada con enlace opcional. |
| 7 | Historial | Publicaciones marcadas Publicada (por publicación, no por archivo), de la más reciente a la más antigua, agrupadas por mes, con filtros por red y proyecto, enlace al post y edición desde la misma ventana del Planificador. El Dashboard muestra publicaciones del mes, total y las 8 últimas. |

## Fuera de alcance (por ahora)

- Publicación automática en redes sociales.
- Sincronización automática o programada con Drive (solo con botón).
- Escribir, mover o borrar archivos en Drive.
- Funciones de IA.
- Soporte para otros artistas o marcas.
- Subir archivos multimedia a Firebase Storage.
