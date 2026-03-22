const functions = require('firebase-functions');
const admin = require('firebase-admin');
admin.initializeApp();

exports.receiveSmsWebhook = functions.https.onRequest(async (req, res) => {
  // Add CORS headers for cross-origin requests if needed
  res.set('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'POST');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.status(204).send('');
    return;
  }

  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).send('Method Not Allowed');
  }

  try {
    // Support both JSON body and Query Parameters (for apps like Tasker)
    const academyId = req.body.academyId || req.query.academyId;
    const sender = req.body.sender || req.query.sender || req.body.title || req.query.title;
    const messageBody = req.body.messageBody || req.query.messageBody || req.body.text || req.query.text;

    if (!academyId || !messageBody) {
      console.error('Missing data:', { body: req.body, query: req.query });
      return res.status(400).send({ error: 'Missing academyId or messageBody (or text)' });
    }

    const { getFirestore, FieldValue } = require('firebase-admin/firestore');
    const db = getFirestore(admin.app(), 'ai-studio-6a926abd-c024-445c-93de-a7c05daa6884');
    
    // Write to Firestore
    await db.collection('Academies').doc(academyId).collection('Bank_SMS_Logs').add({
      sender: sender || 'Unknown',
      messageBody: messageBody,
      status: 'Unclaimed',
      receivedAt: FieldValue.serverTimestamp()
    });

    res.status(200).send({ success: true, message: 'SMS logged successfully' });
  } catch (error) {
    console.error('Webhook Error:', error);
    res.status(500).send({ error: 'Internal Server Error' });
  }
});
