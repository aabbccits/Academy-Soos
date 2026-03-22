const admin = require('firebase-admin');
admin.initializeApp({ projectId: 'gen-lang-client-0913299074' });
try {
  const { getFirestore } = require('firebase-admin/firestore');
  const db = getFirestore(admin.app(), 'ai-studio-6a926abd-c024-445c-93de-a7c05daa6884');
  console.log('Success:', db.databaseId);
} catch (e) {
  console.error('Error:', e.message);
}
