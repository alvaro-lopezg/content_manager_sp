// Read-only Firestore access for the dashboard.
import { db, collection, getDocs, query, where, toDate } from '../../firebase/firestore.js';
import { normalizeContentStatus, publicationContentIds, PUBLICATION_STATUS } from '../../utils/constants.js';

export async function loadDashboardData() {
  const [projectSnapshot, contentSnapshot, publicationSnapshot] = await Promise.all([
    getDocs(collection(db, 'projects')),
    getDocs(collection(db, 'content')),
    getDocs(query(collection(db, 'publications'), where('status', '==', PUBLICATION_STATUS.PUBLISHED))),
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

  const publications = publicationSnapshot.docs.map((snapshot) => {
    const data = snapshot.data();
    return {
      id: snapshot.id,
      contentIds: publicationContentIds(data),
      projectId: data.projectId,
      platform: data.platform,
      format: data.format,
      status: data.status,
      publishedAt: toDate(data.publishedAt),
      scheduledAt: toDate(data.scheduledAt),
    };
  });

  return { projects, content, publications };
}
