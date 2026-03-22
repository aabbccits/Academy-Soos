import express from 'express';
import cors from 'cors';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, addDoc, serverTimestamp, doc } from 'firebase/firestore';
import fs from 'fs';

// Read firebase config
const firebaseConfig = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'firebase-applet-config.json'), 'utf-8'));

// Initialize Firebase Client SDK
const appFirebase = initializeApp(firebaseConfig);
const db = getFirestore(appFirebase, firebaseConfig.firestoreDatabaseId);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(cors());
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // API routes FIRST
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  // Webhook endpoint for SMS - Handling all methods to avoid 405
  app.all(['/api/webhook/sms', '/api/webhook/sms/'], async (req, res) => {
    // Set CORS headers explicitly for this endpoint
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, PATCH, DELETE');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    // Handle CORS preflight
    if (req.method === 'OPTIONS') {
      return res.status(200).end();
    }

    try {
      console.log('--- WEBHOOK RECEIVED ---');
      console.log('Method:', req.method);
      console.log('Headers:', req.headers);
      console.log('Body:', req.body);
      console.log('Query:', req.query);
      
      const academyId = req.body.academyId || req.query.academyId;
      const sender = req.body.sender || req.query.sender || req.body.title || req.query.title || req.body.from || req.query.from || 'Unknown';
      const keyword = req.body.keyword || req.query.keyword || '';
      const rawMessage = req.body.messageBody || req.query.messageBody || req.body.text || req.query.text || req.body.content || req.query.content || req.body.message || req.query.message;
      
      const messageBody = keyword ? `[${keyword}] ${rawMessage}` : rawMessage;

      if (!academyId || !messageBody) {
        console.log('Webhook SMS: Missing data', { academyId, messageBody });
        return res.status(400).send({ error: 'Missing academyId or messageBody' });
      }

      const logsRef = collection(db, 'Academies', academyId, 'Bank_SMS_Logs');
      const docRef = await addDoc(logsRef, {
        sender: sender || 'Unknown',
        messageBody: messageBody,
        status: 'Unclaimed',
        receivedAt: serverTimestamp()
      });
      res.status(200).send({ success: true, message: 'SMS logged successfully', path: docRef.path });
    } catch (error: any) {
      console.error('Webhook Error:', error);
      res.status(500).send({ error: 'Internal Server Error' });
    }
  });

  // Webhook endpoint for Admissions - Handling all methods to avoid 405
  app.all(['/api/webhook/admission', '/api/webhook/admission/'], async (req, res) => {
    if (req.method === 'OPTIONS') {
      return res.status(200).end();
    }

    try {
      const data = { ...req.body, ...req.query };
      const { academyId, fullName, whatsappNumber, courseName, feeAmount, transactionId, email } = data;

      if (!academyId || !fullName || !whatsappNumber || !courseName || !transactionId) {
        return res.status(400).send({ error: 'Missing required fields' });
      }

      const studentsRef = collection(db, 'Academies', academyId, 'Pending_Students');
      const docRef = await addDoc(studentsRef, {
        fullName: fullName.trim(),
        whatsappNumber: whatsappNumber.trim(),
        courseName: courseName.trim(),
        feeAmount: Number(feeAmount) || 0,
        transactionId: transactionId.trim().toLowerCase().replace(/[\s-]/g, ''),
        email: email || '',
        status: 'Pending',
        appliedAt: serverTimestamp(),
        source: 'Google Form Webhook'
      });

      res.status(200).send({ success: true, message: 'Admission logged successfully', path: docRef.path });
    } catch (error: any) {
      console.error('Admission Webhook Error:', error);
      res.status(500).send({ error: 'Internal Server Error' });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
