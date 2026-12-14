// Read-only Firestore access for the dashboard.
import { db, collection, getDocs } from '../../firebase/firestore.js';
import { normalizeContentStatus } from '../../utils/constants.js';

export async function loadDashboardData() {
  const [projectSnapshot, contentSnapshot] = await Promise.all([
    getDocs(collection(db, 'projects')),
    getDocs(collection(db, 'content')),
  ]);

  const projects = projectSnapshot.docs.map((snapshot) => {
    const data = snapshot.data();
    return { id: snapshot.id, name: data.name, code: data.code, inDrive: data.inDrive !== false };
  });

  const content = contentSnapshot.docs.map((snapshot) => {
    const data = snapshot.data();
    return {
      id: snapshot.id,
      name: data.name,
      fileName: data.fileName ?? '',
      projectId: data.projectId,
      type: data.type,
      songCode: data.songCode ?? '',
      songName: data.songName ?? '',
      status: normalizeContentStatus(data.status),
      inDrive: data.inDrive !== false,
    };
  });

  return { projects, content };
}
