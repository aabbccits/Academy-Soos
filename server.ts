import express from 'express';
import cors from 'cors';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection, addDoc, serverTimestamp, doc, getDocs, query, where, writeBatch, getDoc } from 'firebase/firestore';
import fs from 'fs';

// Read firebase config
const firebaseConfig = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'firebase-applet-config.json'), 'utf-8'));

// Initialize Firebase Client SDK
const appFirebase = initializeApp(firebaseConfig);
const db = getFirestore(appFirebase, firebaseConfig.firestoreDatabaseId);

// Auto-verification engine
async function runAutoVerification(academyId: string) {
  try {
    console.log(`[Auto-Verification] Starting for academy: ${academyId}`);
    
    // 1. Fetch all pending students
    const pendingRef = collection(db, 'Academies', academyId, 'Pending_Students');
    const pendingSnapshot = await getDocs(pendingRef);
    if (pendingSnapshot.empty) {
      console.log(`[Auto-Verification] No pending students found.`);
      return;
    }
    
    // 2. Fetch all unclaimed SMS logs
    const smsRef = collection(db, 'Academies', academyId, 'Bank_SMS_Logs');
    const unclaimedQuery = query(smsRef, where('status', '==', 'Unclaimed'));
    const smsSnapshot = await getDocs(unclaimedQuery);
    if (smsSnapshot.empty) {
      console.log(`[Auto-Verification] No unclaimed SMS logs found.`);
      return;
    }
    
    // 3. Fetch Academy settings for email
    const settingsRef = doc(db, 'Academies', academyId, 'Settings', 'General');
    const settingsSnap = await getDoc(settingsRef);
    const settings = settingsSnap.exists() ? settingsSnap.data() : null;
    
    // 4. Fetch all approved students to check for duplicate transaction IDs
    const approvedRef = collection(db, 'Academies', academyId, 'Approved_Students');
    const approvedSnapshot = await getDocs(approvedRef);
    const approvedTIDs = new Set<string>();
    approvedSnapshot.forEach(doc => {
      const data = doc.data();
      if (data.transactionId) {
        approvedTIDs.add(data.transactionId.replace(/[\s\-,]/g, '').toLowerCase());
      }
    });

    const batch = writeBatch(db);
    let matchCount = 0;
    
    const sanitize = (str: string) => str.replace(/[\s\-,]/g, '').toLowerCase();
    
    const unclaimedLogs = smsSnapshot.docs.map(d => ({ id: d.id, ...d.data() }));
    const emailsToSend: any[] = [];

    for (const studentDoc of pendingSnapshot.docs) {
      const student = studentDoc.data();
      const sanitizedTID = sanitize(student.transactionId || '');
      if (!sanitizedTID) continue;
      
      // CRITICAL SECURITY CHECK: Ensure this transaction ID hasn't been used by an already approved student
      if (approvedTIDs.has(sanitizedTID)) {
        console.log(`[Auto-Verification] Transaction ID ${sanitizedTID} already used. Skipping student ${student.fullName}.`);
        continue;
      }

      const matchedLogIndex = unclaimedLogs.findIndex((log: any) => sanitize(log.messageBody).includes(sanitizedTID));

      if (matchedLogIndex > -1) {
        const matchedLog = unclaimedLogs[matchedLogIndex];
        matchCount++;
        const admissionId = `ADM-${Math.floor(1000 + Math.random() * 9000)}`;

        // 1. Create in Approved_Students
        const newApprovedRef = doc(collection(db, 'Academies', academyId, 'Approved_Students'));
        batch.set(newApprovedRef, {
          ...student,
          status: 'Approved',
          admissionId,
          approvedAt: serverTimestamp(),
          matchedLogId: matchedLog.id
        });

        // Add to set to prevent duplicate approvals in the same run
        approvedTIDs.add(sanitizedTID);

        // 2. Delete from Pending_Students
        batch.delete(studentDoc.ref);

        // 3. Update Bank_SMS_Logs
        const logDocRef = doc(db, 'Academies', academyId, 'Bank_SMS_Logs', matchedLog.id);
        batch.update(logDocRef, {
          status: `Claimed by ${student.fullName}`
        });

        unclaimedLogs.splice(matchedLogIndex, 1);
        
        // Queue email
        if (student.email && settings?.appsScriptUrl) {
          emailsToSend.push({
            url: settings.appsScriptUrl,
            payload: {
              action: 'sendApprovalEmail',
              email: student.email,
              fullName: student.fullName,
              courseName: student.courseName,
              welcomeMessage: settings.welcomeMessage || '',
              classLink: settings.classLink || ''
            }
          });
        }
      }
    }

    if (matchCount > 0) {
      await batch.commit();
      console.log(`[Auto-Verification] Complete. Successfully matched and approved ${matchCount} students.`);
      
      // Send emails asynchronously
      for (const emailData of emailsToSend) {
        try {
          await fetch(emailData.url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(emailData.payload)
          });
          console.log(`[Auto-Verification] Sent email to ${emailData.payload.email}`);
        } catch (e) {
          console.error("[Auto-Verification] Failed to send auto-approval email:", e);
        }
      }
    } else {
      console.log(`[Auto-Verification] Complete. No new matches found.`);
    }
  } catch (error) {
    console.error("[Auto-Verification] Error:", error);
  }
}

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
      console.log('Body:', req.body);
      
      const academyId = req.body.academyId || req.query.academyId;
      const sender = req.body.sender || req.query.sender || req.body.title || req.query.title || req.body.from || req.query.from || 'Unknown';
      const keyword = req.body.keyword || req.query.keyword || '';
      const rawMessage = req.body.messageBody || req.query.messageBody || req.body.text || req.query.text || req.body.content || req.query.content || req.body.message || req.query.message;
      
      const messageBody = keyword ? `[${keyword}] ${rawMessage}` : rawMessage;

      if (!academyId || !messageBody) {
        console.log('Webhook SMS: Missing data', { academyId, messageBody });
        return res.status(400).send({ error: 'Missing academyId or messageBody' });
      }

      const sanitize = (str: string) => str.replace(/[\s\-,]/g, '').toLowerCase();
      const sanitizedMessage = sanitize(messageBody);

      // 1. Fetch all pending students
      const pendingRef = collection(db, 'Academies', academyId, 'Pending_Students');
      const pendingSnapshot = await getDocs(pendingRef);
      
      let matchedStudent: any = null;
      let matchedStudentDoc: any = null;

      // 2. Check if the SMS contains any pending student's TID
      for (const docSnap of pendingSnapshot.docs) {
        const student = docSnap.data();
        const studentTID = sanitize(student.transactionId || '');
        
        if (studentTID && sanitizedMessage.includes(studentTID)) {
          // Check if this TID is already in Approved_Students to prevent duplicates
          const approvedRef = collection(db, 'Academies', academyId, 'Approved_Students');
          const approvedSnapshot = await getDocs(approvedRef);
          let alreadyApproved = false;
          
          approvedSnapshot.forEach(appDoc => {
            const appData = appDoc.data();
            if (sanitize(appData.transactionId || '') === studentTID) {
              alreadyApproved = true;
            }
          });

          if (!alreadyApproved) {
            matchedStudent = student;
            matchedStudentDoc = docSnap;
            break; // Found our match
          }
        }
      }

      const logsRef = collection(db, 'Academies', academyId, 'Bank_SMS_Logs');
      const batch = writeBatch(db);

      if (matchedStudent) {
        console.log(`[Webhook Auto-Approve] Match found for TID: ${matchedStudent.transactionId}`);
        
        // 1. Save SMS as Claimed
        const smsDocRef = doc(logsRef);
        batch.set(smsDocRef, {
          sender: sender || 'Unknown',
          messageBody: messageBody,
          status: `Claimed by ${matchedStudent.fullName}`,
          receivedAt: serverTimestamp()
        });

        // 2. Move student to Approved_Students
        const admissionId = `ADM-${Math.floor(1000 + Math.random() * 9000)}`;
        const approvedRef = doc(collection(db, 'Academies', academyId, 'Approved_Students'));
        batch.set(approvedRef, {
          ...matchedStudent,
          status: 'Approved',
          admissionId,
          approvedAt: serverTimestamp(),
          matchedLogId: smsDocRef.id
        });

        // 3. Delete from Pending_Students
        batch.delete(matchedStudentDoc.ref);

        await batch.commit();
        console.log(`[Webhook Auto-Approve] Successfully approved ${matchedStudent.fullName}`);
        
        res.status(200).send({ 
          success: true, 
          message: 'SMS logged and student auto-approved successfully', 
          path: smsDocRef.path,
          autoApproved: true,
          studentName: matchedStudent.fullName
        });

        // Try to send email asynchronously
        try {
          const settingsRef = doc(db, 'Academies', academyId, 'Settings', 'General');
          const settingsSnap = await getDoc(settingsRef);
          if (settingsSnap.exists()) {
            const settings = settingsSnap.data();
            if (matchedStudent.email && settings.appsScriptUrl) {
              fetch(settings.appsScriptUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  action: 'sendApprovalEmail',
                  email: matchedStudent.email,
                  fullName: matchedStudent.fullName,
                  courseName: matchedStudent.courseName,
                  welcomeMessage: settings.welcomeMessage || '',
                  classLink: settings.classLink || ''
                })
              }).catch(e => console.error("Email send failed:", e));
            }
          }
        } catch (e) {
          console.error("Error fetching settings for email:", e);
        }

      } else {
        // No match found, save as Unclaimed
        console.log(`[Webhook Auto-Approve] No match found. Saving as Unclaimed.`);
        const smsDocRef = await addDoc(logsRef, {
          sender: sender || 'Unknown',
          messageBody: messageBody,
          status: 'Unclaimed',
          receivedAt: serverTimestamp()
        });
        
        res.status(200).send({ 
          success: true, 
          message: 'SMS logged as Unclaimed', 
          path: smsDocRef.path,
          autoApproved: false
        });
      }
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
      
      // Trigger auto-verification asynchronously
      runAutoVerification(academyId).catch(console.error);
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
