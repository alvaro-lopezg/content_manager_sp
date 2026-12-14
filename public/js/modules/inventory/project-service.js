// Read-only access to projects (one per Drive folder). Projects are created and linked by the Drive sync.
import { db, collection, doc, getDoc, getDocs } from '../../firebase/firestore.js';

function toProject(snapshot) {
  const data = snapshot.data();
  return {
    id: snapshot.id,
    name: data.name,
    code: data.code,
    type: data.type === 'ALBUM' ? 'ALBUM' : 'SINGLE',
    songs: Array.isArray(data.songs) ? data.songs : [],
    driveFolderId: data.driveFolderId ?? null,
    inDrive: data.inDrive !== false,
  };
}

export async function listProjects() {
  const snapshot = await getDocs(collection(db, 'projects'));
  return snapshot.docs.map(toProject).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export async function getProject(projectId) {
  const snapshot = await getDoc(doc(db, 'projects', projectId));
  return snapshot.exists() ? toProject(snapshot) : null;
}
