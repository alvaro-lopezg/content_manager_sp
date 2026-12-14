// Pure functions: turn a Drive folder scan into a list of Firestore changes.
// No network or Firestore access here, so this logic can be tested in isolation.
//
// Expected Drive structure:
//   Single: <root>/<PROJECT_CODE>/<REELS|BTS|PHOTOS|COVERS>/<file>
//   Album:  <root>/<PROJECT_CODE>/<SONG_CODE>/<REELS|BTS|PHOTOS|COVERS>/<file>
//           (an album can also have type folders of its own, for album-wide content)
// A project is an album when it has at least one song folder: a validly named folder that is
// empty or contains at least one type folder. Anything else is reported as a warning and skipped.

import { DRIVE_TYPE_FOLDERS, LEGACY_CONTENT_STATUS } from '../../utils/constants.js';

const PROJECT_CODE_PATTERN = /^[A-Z0-9_]{2,40}$/;
const UPPERCASE_TOKEN = /^[A-Z0-9]+$/;

export const WARNING_LABELS = Object.freeze({
  FILE_AT_ROOT: 'Archivo suelto en la carpeta raíz',
  INVALID_PROJECT_FOLDER: 'Carpeta de proyecto con nombre inválido (usa MAYÚSCULAS, números y _)',
  FILE_OUTSIDE_TYPE_FOLDER: 'Archivo fuera de REELS/BTS/PHOTOS/COVERS',
  UNKNOWN_TYPE_FOLDER: 'Subcarpeta no reconocida (usa REELS, BTS, PHOTOS o COVERS)',
  NESTED_FOLDER: 'Subcarpeta dentro de una carpeta de tipo (no se lee)',
  FILE_IN_SONG_OUTSIDE_TYPE_FOLDER: 'Archivo suelto en la carpeta de una canción (va dentro de REELS/BTS/PHOTOS/COVERS)',
  UNKNOWN_SONG_SUBFOLDER: 'Subcarpeta no reconocida dentro de una canción (usa REELS, BTS, PHOTOS o COVERS)',
});

export const PROJECT_TYPE = Object.freeze({ SINGLE: 'SINGLE', ALBUM: 'ALBUM' });

// "UN_BOLERO" -> "Un Bolero"
export function humanizeCode(code) {
  return code
    .split('_')
    .filter(Boolean)
    .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
    .join(' ');
}

// "UB_R01_Fragmento_1.mp4" -> { code: "UB_R01", name: "Fragmento 1" }
// The code is the leading run of all-uppercase tokens; the rest is the readable name.
export function parseFileName(fileName) {
  const baseName = fileName.replace(/\.[^.]+$/, '');
  const tokens = baseName.split(/[_\s]+/).filter(Boolean);

  const codeTokens = [];
  for (const token of tokens) {
    if (!UPPERCASE_TOKEN.test(token)) break;
    codeTokens.push(token);
  }
  const nameTokens = tokens.slice(codeTokens.length);
  const code = codeTokens.join('_');

  return {
    code,
    name: nameTokens.length ? nameTokens.join(' ') : code || baseName,
  };
}

export function typeFromFolderName(folderName) {
  return DRIVE_TYPE_FOLDERS[folderName.trim().toUpperCase()] ?? null;
}

export function isProjectFolderName(folderName) {
  return PROJECT_CODE_PATTERN.test(folderName.trim());
}

// "01_INTRO" -> "Intro", "KITCHEN_TALKS" -> "Kitchen Talks" (the track number is shown apart).
export function songNameFromCode(code) {
  return humanizeCode(code.replace(/^\d+_/, '')) || code;
}

const isFolderItem = (item) => Array.isArray(item.children);
const isTypeFolder = (item) => isFolderItem(item) && Boolean(typeFromFolderName(item.name));

// Empty song folders count too, so songs show up before their material is uploaded.
function isSongFolder(item) {
  return (
    isFolderItem(item) &&
    !isTypeFolder(item) &&
    isProjectFolderName(item.name) &&
    (item.children.length === 0 || item.children.some(isTypeFolder))
  );
}

const byTrackOrder = (a, b) => a.code.localeCompare(b.code, 'es', { numeric: true });

// Same songs, same order: used to skip writes when nothing changed.
export function sameSongs(a = [], b = []) {
  return a.length === b.length && a.every((song, index) => song.code === b[index].code && song.name === b[index].name && song.folderId === b[index].folderId);
}

// Files of one type folder; nested folders are reported and skipped.
function collectTypeFolder(typeFolder, basePath, song, warnings) {
  const type = typeFromFolderName(typeFolder.name);
  const files = [];
  for (const item of typeFolder.children) {
    if (isFolderItem(item)) {
      warnings.push({ kind: 'NESTED_FOLDER', path: `${basePath}/${typeFolder.name}/${item.name}/` });
    } else {
      files.push({ ...item, type, songCode: song?.code ?? '', songName: song ? songNameFromCode(song.code) : '', songFolderId: song?.id ?? '' });
    }
  }
  return files;
}

/**
 * Interprets the folder tree of one project (pure).
 * children: Drive items of the project folder; folders carry `children` (listed down to the files).
 * Returns { code, folderId, type, files, songs: [{ code, name, folderId }] (track order), warnings }.
 */
export function interpretProjectTree(projectFolder, children) {
  const code = projectFolder.name.trim();
  const warnings = [];
  const files = [];
  const songs = [];

  for (const child of children) {
    if (!isFolderItem(child)) {
      warnings.push({ kind: 'FILE_OUTSIDE_TYPE_FOLDER', path: `${code}/${child.name}` });
    } else if (isTypeFolder(child)) {
      files.push(...collectTypeFolder(child, code, null, warnings));
    } else if (isSongFolder(child)) {
      const song = { code: child.name.trim(), id: child.id };
      songs.push({ code: song.code, name: songNameFromCode(song.code), folderId: song.id });
      const songPath = `${code}/${child.name}`;
      for (const item of child.children) {
        if (!isFolderItem(item)) warnings.push({ kind: 'FILE_IN_SONG_OUTSIDE_TYPE_FOLDER', path: `${songPath}/${item.name}` });
        else if (isTypeFolder(item)) files.push(...collectTypeFolder(item, songPath, song, warnings));
        else warnings.push({ kind: 'UNKNOWN_SONG_SUBFOLDER', path: `${songPath}/${item.name}/` });
      }
    } else {
      warnings.push({ kind: 'UNKNOWN_TYPE_FOLDER', path: `${code}/${child.name}/` });
    }
  }

  return {
    code,
    folderId: projectFolder.id,
    type: songs.length > 0 ? PROJECT_TYPE.ALBUM : PROJECT_TYPE.SINGLE,
    files,
    songs: songs.sort(byTrackOrder),
    warnings,
  };
}

/**
 * Builds the change list.
 * @param scan { projects: [{ folderId, code, type, songs, files: [{ id, name, mimeType, webViewLink, modifiedTime, type, songCode, songName, songFolderId }] }] }
 * @param existingProjects [{ id, code, type, songs, driveFolderId, inDrive }]
 * @param existingContent  [{ id, name, code, fileName, projectId, type, songCode, songName, songFolderId, driveUrl, mimeType, driveModifiedTime, inDrive }]
 * @param existingPublications [{ id, contentIds }]
 * Content changes reference projects by code (`projectCode`), because new projects have no ID yet.
 * Projects and files no longer in Drive are deleted. A publication loses the deleted files
 * (carousel order kept) and is deleted only when none of its files is left.
 */
export function planSync(scan, existingProjects, existingContent, existingPublications = []) {
  const projectsByCode = new Map(existingProjects.map((project) => [project.code, project]));
  const projectCodeById = new Map(existingProjects.map((project) => [project.id, project.code]));
  const contentById = new Map(existingContent.map((item) => [item.id, item]));

  const plan = {
    projectCreates: [],
    projectUpdates: [],
    projectDeletes: [],
    contentCreates: [],
    contentUpdates: [],
    contentDeletes: [],
    publicationDeletes: [],
    publicationUpdates: [],
  };

  const seenProjectCodes = new Set();
  const seenFileIds = new Set();

  for (const scannedProject of scan.projects) {
    seenProjectCodes.add(scannedProject.code);
    const existingProject = projectsByCode.get(scannedProject.code);

    if (!existingProject) {
      plan.projectCreates.push({
        code: scannedProject.code,
        name: humanizeCode(scannedProject.code),
        type: scannedProject.type,
        songs: scannedProject.songs ?? [],
        driveFolderId: scannedProject.folderId,
      });
    } else if (
      existingProject.driveFolderId !== scannedProject.folderId ||
      existingProject.inDrive !== true ||
      existingProject.type !== scannedProject.type ||
      !sameSongs(existingProject.songs, scannedProject.songs ?? [])
    ) {
      plan.projectUpdates.push({
        id: existingProject.id,
        driveFolderId: scannedProject.folderId,
        type: scannedProject.type,
        songs: scannedProject.songs ?? [],
      });
    }

    for (const file of scannedProject.files) {
      seenFileIds.add(file.id);
      const { code, name } = parseFileName(file.name);
      const driveFields = {
        name,
        code,
        fileName: file.name,
        type: file.type,
        songCode: file.songCode ?? '',
        songName: file.songName ?? '',
        songFolderId: file.songFolderId ?? '',
        driveUrl: file.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(file.id)}/view`,
        mimeType: file.mimeType,
        driveModifiedTime: file.modifiedTime ?? '',
        inDrive: true,
      };
      const existingItem = contentById.get(file.id);

      if (!existingItem) {
        plan.contentCreates.push({ id: file.id, projectCode: scannedProject.code, ...driveFields });
        continue;
      }

      const isSameProject = projectCodeById.get(existingItem.projectId) === scannedProject.code;
      const migratedStatus = LEGACY_CONTENT_STATUS[existingItem.status];
      const hasChanges =
        !isSameProject || Boolean(migratedStatus) || Object.entries(driveFields).some(([field, value]) => (existingItem[field] ?? '') !== value);
      if (hasChanges) {
        plan.contentUpdates.push({
          id: file.id,
          projectCode: scannedProject.code,
          ...driveFields,
          ...(migratedStatus ? { status: migratedStatus } : {}),
        });
      }
    }
  }

  for (const project of existingProjects) {
    if (!seenProjectCodes.has(project.code)) plan.projectDeletes.push({ id: project.id });
  }
  for (const item of existingContent) {
    if (!seenFileIds.has(item.id)) plan.contentDeletes.push({ id: item.id });
  }
  const deletedContentIds = new Set(plan.contentDeletes.map((item) => item.id));
  for (const publication of existingPublications) {
    const remaining = publication.contentIds.filter((contentId) => !deletedContentIds.has(contentId));
    if (remaining.length === 0) plan.publicationDeletes.push({ id: publication.id });
    else if (remaining.length < publication.contentIds.length) plan.publicationUpdates.push({ id: publication.id, contentIds: remaining });
  }

  return plan;
}

export function summarizePlan(plan) {
  return {
    projectsCreated: plan.projectCreates.length,
    contentCreated: plan.contentCreates.length,
    contentUpdated: plan.contentUpdates.length,
    contentDeleted: plan.contentDeletes.length,
    projectsDeleted: plan.projectDeletes.length,
    publicationsDeleted: plan.publicationDeletes.length,
    publicationsTrimmed: plan.publicationUpdates.length,
  };
}
