# Soul in Pill Content Manager

## Project Overview

Build a personal web application to manage, organize, and plan all audiovisual content and social media publications for Soul in Pill.

The application will serve as a centralized content management system. The primary goal is to track:

- Available audiovisual material.
- Content organized by musical project.
- Planned publications.
- Published content.
- Publication dates.
- Social media platforms.
- Captions and hashtags.
- Publication history.

This application is exclusively for Soul in Pill. Do not introduce support for other artists or brands at this stage.

## Technology Stack

- HTML5
- CSS3
- Vanilla JavaScript (ES Modules)
- Firebase Firestore
- Firebase Authentication
- Firebase Hosting
- Google Drive for multimedia storage

Do not introduce React, Angular, Vue, Next.js, TypeScript, npm build steps, or unnecessary frameworks. Load the Firebase SDK as ES modules from the official CDN (`https://www.gstatic.com/firebasejs/13.4.0/...`). Only `js/firebase/*.js` import the CDN; services import from `js/firebase/firestore.js`.

## Architecture Decisions

- **Single-page app with hash routing.** One `public/index.html` holds the layout (sidebar + navbar + view outlet). `public/js/router.js` maps `#/<path>` to a module. There is no `pages/` folder.
- **Routes are declared once** in `public/js/routes.js`. The sidebar and router both read it. Adding a section = add a route + a module folder.
- **Module contract:** every view module in `public/js/modules/<name>/` exports `render(container, route)`. Modules do not import each other.
- **Layers inside a module:** `<name>.js` (view), `<name>-form.js` (forms, if any), `<name>-service.js` (data access). Only service files talk to Firestore.
- **Shared code:** `js/components/` (UI pieces), `js/utils/` (pure helpers, enums in `constants.js`), `js/firebase/` (SDK init, auth).
- **Escape all user data** with `escapeHtml()` from `js/utils/html-utils.js` before putting it in `innerHTML`.
- **UI language is Spanish; code, identifiers and stored enum values are English.**
- **Router passes params:** `#/inventory/<projectId>` calls `render(container, route, ['<projectId>'])`. Each navigation renders into a fresh container.
- **Inventory owns projects and content:** `js/modules/inventory/` has `project-service.js` (read-only projects), `content-service.js` (content + `settings/drive`), the Drive sync and the content form. Projects are not editable: name and code come from the Drive folder.
- **Access control:** Google sign-in + `allowedUsers/{email}` documents, enforced in `firestore.rules`. Collections whose module is not built yet are read-only in the rules; open writes when building that module.
- **Deploy rules** with `firebase deploy --only firestore`.
- **No mock data:** every view reads Firestore.
- **Planner** (`js/modules/planner/`): `publication-model.js` holds the pure rules (validation, hashtags, `nextContentStatus`); `publication-service.js` writes a publication and its content status in one batch.
- **Hoy** (`#/today`, `js/modules/planner/today.js`): phone-first list of today's and overdue publications (open in Drive, copy caption, mark published). It lives in the planner module because it reuses its service and rules.
- **Historial** (`#/history`, `js/modules/planner/history.js`): published publications by month; reuses the planner's service, model (`groupPublishedByMonth`) and publication window.

## Architecture Principles

1. Use a modular architecture.
2. Separate UI components, business logic, and Firebase services.
3. Keep each module independent.
4. Avoid unnecessary abstractions.
5. Use reusable components.
6. Do not duplicate business logic.
7. Keep Firebase interactions inside service files.
8. Never expose private credentials.
9. Use Firestore Security Rules.
10. Follow the existing folder structure.

## Google Drive

Google Drive is the primary multimedia storage system. Do not upload multimedia files to Firebase Storage.

The app reads Drive (read-only metadata, scope `drive.metadata.readonly`) when the user presses "Sincronizar con Drive" in the Inventory. Never on a timer, never on page load.

- Root folder is fixed: the folder named `Content_tracker` (constant `DRIVE_ROOT_FOLDER_NAME`), found by name on every sync among folders the signed-in account can access (owned, shared, shared drives). Zero or several matches = error. `settings/drive` only records the last synced folder ID and time. Structure: single `<root>/<PROJECT_CODE>/<REELS|BTS|PHOTOS|COVERS>/<file>`; album `<root>/<PROJECT_CODE>/<SONG_CODE>/<TYPE>/<file>`, plus optional album-wide type folders. A project is an album when it has a song folder (valid code name that is empty or contains a type folder); the sync sets `projects.type` (`SINGLE`/`ALBUM`) and `projects.songs` (`[{ code, name, folderId }]`, empty songs included). Content carries `songCode`, `songName`, `songFolderId` (`''` outside songs). Pure tree interpretation: `interpretProjectTree` in `drive-sync-plan.js`.
- Each project folder creates or links a `projects` document (code = folder name). Each file creates or updates a `content` document whose ID is the Drive file ID.
- Drive owns: file name, code, project, type, link. The app owns only content status and notes.
- Files or projects that disappear from Drive are deleted from Firestore on the next sync, and removed from the `contentIds` of their publications; a publication left with no files is deleted. A scan with zero project folders aborts without deleting anything.
- Anything outside the convention is reported as a warning and not imported.
- Drive access token: requested on demand with `reauthenticateWithPopup` (must run inside a click handler), cached in `sessionStorage` for ~50 min.
- Code: `js/drive/drive-api.js` (REST client), `js/modules/inventory/drive-sync-plan.js` (pure planning, testable), `drive-sync.js` (scan + batched writes).

## Google Calendar

Publications can invite people by Google Calendar. No backend: the browser calls the Calendar REST API (`js/calendar/calendar-api.js`) with the scope `calendar.events`, requested on demand like Drive (`requestCalendarAccessToken`, must start inside the click handler, before any await).

- One event per publication, in the **primary calendar of whoever created it** (`calendarOwner`); attendees = `notifyEmails` (band members from `allowedUsers` + typed addresses, max 20). `sendUpdates=all`: Google emails invitations, changes and cancellations.
- An event exists while the publication has a date, is SCHEDULED or PUBLISHED and has invitees (`calendarAction` in `publication-model.js`). Published adds ✅ to the title; cancel/delete removes the event.
- Only the owner can change the event; others' edits are saved in the app and they are told Calendar was not updated.
- The publication is always saved first; Calendar failures are reported, never undo the save. Saving again retries.
- Publications deleted by the Drive sync keep their Calendar events (the sync has no Calendar permission).

## Database

Firestore collections: `projects`, `content`, `publications`, plus `allowedUsers` and `settings`. Platforms/formats are the `PLATFORMS` constant (mirrored in `firestore.rules`). See `docs/database-schema.md`.

A content item can have multiple publications across platforms, and a publication can hold several content items (`contentIds`, carousel order, 1 to 20, same project; only formats in `PLATFORMS[*].multiFileFormats`). Each publication keeps its own status and dates. Publishing a content item on Instagram must not mark its TikTok or YouTube publications as published. See `docs/business-rules.md`.

## Development Workflow

Development is incremental and module-based. Never implement the entire application in one step.

For every module:

1. Analyze the requirements.
2. Propose the implementation.
3. Explain which files will be created or modified.
4. Implement only the requested module.
5. Test the implementation: syntax-check every JS file and test pure logic (validation, sync planning, date math) with Node. There are no manual test documents.
6. Report what was completed.
7. Identify known limitations.
8. Wait for approval before starting the next module.

Do not modify unrelated modules without approval.

## Development Phases

See `docs/roadmap.md` for current status.

1. Application Layout ✅
2. Login + Firestore ✅ (projects have no page of their own)
3. Content Inventory ✅: Drive folders → content, status Por publicar / Publicado / Descartado; albums with song subfolders (`#/inventory/<projectId>/<songCode>`)
4. Publication Planner: month calendar (click a day to see it and schedule on it), one publication per network + format; publishing updates content status automatically
5. Dashboard ✅ (real data: active projects, available content, published content)
6. Hoy (mobile publishing view): today's and overdue publications, copy caption, mark published with link

7. Historial ✅ (`#/history`, `js/modules/planner/history.js`): published posts (publications, not files), newest first, grouped by month, filter by network and project. Dashboard shows posts this month / total and the latest posts (`dashboard-model.js` holds the dashboard's pure summaries).
8. Google Calendar invitations: per publication, organizer = whoever schedules, invitees chosen in the form

## Code Quality

- Clear, descriptive names. Small, focused functions.
- Comments only when necessary.
- Handle errors explicitly; validate user input.
- No duplicated code; consistent naming.
- Readable over clever.

## UI Guidelines

Modern, minimal, dark-themed interface reflecting a music collective focused on rap, jazz, funk, and alternative hip-hop. Design tokens live in `public/css/main.css`; reuse them instead of hardcoding colors.

Prioritize clean navigation, readable tables, clear status indicators, simple forms, responsive layouts. Avoid excessive animations and visual complexity.

## Important Restrictions

- No automatic social media publishing.
- No background or scheduled Drive sync; Drive is read only when the user presses the sync button.
- Never write, move or delete files in Drive.
- No AI features yet.
- No unnecessary dependencies.
- No features outside the current development module.

## Running Locally

ES modules do not load from `file://`. Serve the `public/` folder:

```bash
python3 -m http.server 8000 --directory public
```

Then open http://localhost:8000.
