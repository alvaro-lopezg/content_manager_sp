// Drive -> Firestore synchronization: scan the root folder, plan the changes, write them in batches.
// This is the only place that creates or deletes projects; content documents use the Drive file ID as
// their ID, so running the sync twice never duplicates anything. What is gone from Drive is deleted.

import { db, collection, doc, getDocs, writeBatch, serverTimestamp, deleteField } from '../../firebase/firestore.js';
import { publicationContentIds } from '../../utils/constants.js';
import { FOLDER_MIME_TYPE, listFolderChildren } from '../../drive/drive-api.js';
import { planSync, summarizePlan, isProjectFolderName, typeFromFolderName } from './drive-sync-plan.js';

const MAX_WRITES_PER_BATCH = 400; // Firestore limit is 500

export class SyncAbortedError extends Error {}

const isFolder = (item) => item.mimeType === FOLDER_MIME_TYPE;

async function scanProjectFolder(token, projectFolder, warnings) {
  const projectPath = projectFolder.name;
  const children = await listFolderChildren(token, projectFolder.id);
  const files = [];

  const typeFolders = [];
  for (const child of children) {
    if (!isFolder(child)) {
      warnings.push({ kind: 'FILE_OUTSIDE_TYPE_FOLDER', path: `${projectPath}/${child.name}` });
      continue;
    }
    const type = typeFromFolderName(child.name);
    if (!type) {
      warnings.push({ kind: 'UNKNOWN_TYPE_FOLDER', path: `${projectPath}/${child.name}/` });
      continue;
    }
    typeFolders.push({ folder: child, type });
  }

  const typeFolderContents = await Promise.all(
    typeFolders.map(async ({ folder, type }) => ({ folder, type, items: await listFolderChildren(token, folder.id) })),
  );

  for (const { folder, type, items } of typeFolderContents) {
    for (const item of items) {
      if (isFolder(item)) {
        warnings.push({ kind: 'NESTED_FOLDER', path: `${projectPath}/${folder.name}/${item.name}/` });
      } else {
        files.push({ ...item, type });
      }
    }
  }

  return { folderId: projectFolder.id, code: projectFolder.name.trim(), files };
}

async function scanDrive(token, rootFolderId) {
  const warnings = [];
  const rootChildren = await listFolderChildren(token, rootFolderId);
  const projectFolders = [];

  for (const child of rootChildren) {
    if (!isFolder(child)) {
      warnings.push({ kind: 'FILE_AT_ROOT', path: child.name });
    } else if (!isProjectFolderName(child.name)) {
      warnings.push({ kind: 'INVALID_PROJECT_FOLDER', path: `${child.name}/` });
    } else {
      projectFolders.push(child);
    }
  }

  const projects = await Promise.all(projectFolders.map((folder) => scanProjectFolder(token, folder, warnings)));
  return { projects, warnings };
}

async function loadExisting() {
  const [projectSnapshot, contentSnapshot, publicationSnapshot] = await Promise.all([
    getDocs(collection(db, 'projects')),
    getDocs(collection(db, 'content')),
    getDocs(collection(db, 'publications')),
  ]);
  return {
    projects: projectSnapshot.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() })),
    content: contentSnapshot.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() })),
    publications: publicationSnapshot.docs.map((snapshot) => ({ id: snapshot.id, contentIds: publicationContentIds(snapshot.data()) })),
  };
}

// Firestore batches are limited in size; split the writes into several commits.
async function commitInBatches(writeOperations) {
  for (let start = 0; start < writeOperations.length; start += MAX_WRITES_PER_BATCH) {
    const batch = writeBatch(db);
    writeOperations.slice(start, start + MAX_WRITES_PER_BATCH).forEach((applyWrite) => applyWrite(batch));
    await batch.commit();
  }
}

async function applyPlan(plan, existingProjects) {
  const projectIdByCode = new Map(existingProjects.map((project) => [project.code, project.id]));
  const operations = [];

  for (const project of plan.projectCreates) {
    const reference = doc(collection(db, 'projects'));
    projectIdByCode.set(project.code, reference.id);
    operations.push((batch) =>
      batch.set(reference, {
        name: project.name,
        code: project.code,
        type: 'SINGLE',
        description: '',
        status: 'ACTIVE',
        driveFolderId: project.driveFolderId,
        inDrive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
  }

  for (const update of plan.projectUpdates) {
    operations.push((batch) =>
      batch.update(doc(db, 'projects', update.id), { driveFolderId: update.driveFolderId, inDrive: true, updatedAt: serverTimestamp() }),
    );
  }


  for (const { id, projectCode, ...driveFields } of plan.contentCreates) {
    operations.push((batch) =>
      batch.set(doc(db, 'content', id), {
        ...driveFields,
        driveFileId: id,
        projectId: projectIdByCode.get(projectCode),
        description: '',
        status: 'PENDING',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
  }

  for (const { id, projectCode, ...driveFields } of plan.contentUpdates) {
    operations.push((batch) =>
      batch.update(doc(db, 'content', id), {
        ...driveFields,
        projectId: projectIdByCode.get(projectCode),
        updatedAt: serverTimestamp(),
      }),
    );
  }

  // Children first, so a partial run never leaves a publication pointing at deleted content.
  for (const { id } of plan.publicationDeletes) operations.push((batch) => batch.delete(doc(db, 'publications', id)));
  for (const { id, contentIds } of plan.publicationUpdates) {
    operations.push((batch) =>
      batch.update(doc(db, 'publications', id), { contentIds, contentId: deleteField(), updatedAt: serverTimestamp() }),
    );
  }
  for (const { id } of plan.contentDeletes) operations.push((batch) => batch.delete(doc(db, 'content', id)));
  for (const { id } of plan.projectDeletes) operations.push((batch) => batch.delete(doc(db, 'projects', id)));

  await commitInBatches(operations);
}

// Returns { summary, warnings }.
export async function syncDriveFolder(token, rootFolderId) {
  const [scan, existing] = await Promise.all([scanDrive(token, rootFolderId), loadExisting()]);
  if (scan.projects.length === 0 && existing.content.length > 0) {
    // An empty root almost always means the wrong folder or a sharing problem; never wipe everything for it.
    throw new SyncAbortedError('La carpeta de Drive no tiene proyectos. No se borró nada del inventario.');
  }
  const plan = planSync(scan, existing.projects, existing.content, existing.publications);
  await applyPlan(plan, existing.projects);
  return { summary: summarizePlan(plan), warnings: scan.warnings };
}
