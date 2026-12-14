// Pure functions: turn a Drive folder scan into a list of Firestore changes.
// No network or Firestore access here, so this logic can be tested in isolation.
//
// Expected Drive structure:
//   <root>/<PROJECT_CODE>/<REELS|BTS|PHOTOS|COVERS>/<file>
// Anything else is reported as a warning and skipped.

import { DRIVE_TYPE_FOLDERS, LEGACY_CONTENT_STATUS } from '../../utils/constants.js';

const PROJECT_CODE_PATTERN = /^[A-Z0-9_]{2,40}$/;
const UPPERCASE_TOKEN = /^[A-Z0-9]+$/;

export const WARNING_LABELS = Object.freeze({
  FILE_AT_ROOT: 'Archivo suelto en la carpeta raíz',
  INVALID_PROJECT_FOLDER: 'Carpeta de proyecto con nombre inválido (usa MAYÚSCULAS, números y _)',
  FILE_OUTSIDE_TYPE_FOLDER: 'Archivo fuera de REELS/BTS/PHOTOS/COVERS',
  UNKNOWN_TYPE_FOLDER: 'Subcarpeta no reconocida (usa REELS, BTS, PHOTOS o COVERS)',
  NESTED_FOLDER: 'Subcarpeta dentro de una carpeta de tipo (no se lee)',
});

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

/**
 * Builds the change list.
 * @param scan { projects: [{ folderId, code, files: [{ id, name, mimeType, webViewLink, modifiedTime, type }] }] }
 * @param existingProjects [{ id, code, driveFolderId, inDrive }]
 * @param existingContent  [{ id, name, code, fileName, projectId, type, driveUrl, mimeType, driveModifiedTime, inDrive }]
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
      plan.projectCreates.push({ code: scannedProject.code, name: humanizeCode(scannedProject.code), driveFolderId: scannedProject.folderId });
    } else if (existingProject.driveFolderId !== scannedProject.folderId || existingProject.inDrive !== true) {
      plan.projectUpdates.push({ id: existingProject.id, driveFolderId: scannedProject.folderId });
    }

    for (const file of scannedProject.files) {
      seenFileIds.add(file.id);
      const { code, name } = parseFileName(file.name);
      const driveFields = {
        name,
        code,
        fileName: file.name,
        type: file.type,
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
        !isSameProject || Boolean(migratedStatus) || Object.entries(driveFields).some(([field, value]) => existingItem[field] !== value);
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
