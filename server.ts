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

  app.use(cors({ origin: '*', methods: ['GET', 'POST', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization'] }));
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
      console.log('\n=============================================');
      console.log('--- SMS WEBHOOK RECEIVED ---');
      console.log('Method:', req.method);
      console.log('FULL QUERY:', JSON.stringify(req.query, null, 2));
      
      // The Android app might be sending raw text instead of JSON.
      // Let's log the raw body if it's not a parsed object.
      if (Buffer.isBuffer(req.body)) {
         console.log("RAW BODY (Buffer):", req.body.toString('utf8'));
      } else if (typeof req.body === 'string') {
         console.log("RAW BODY (String):", req.body);
      } else {
         console.log("RAW BODY (JSON):", JSON.stringify(req.body, null, 2));
      }
      
      // 1. Academy ID Query Parameter (Prioritize URL query)
      let academyId = req.query.academyId || req.query.id || (req.body && (req.body.academyId || req.body.id));
      
      // 2. Flexible Message Extraction
      let smsText = '';
      let sender = 'Unknown';
      
      if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) {
          // If the app just sends the raw SMS text as the body
          smsText = req.body.toString('utf8');
      } else if (req.body && typeof req.body === 'object') {
          // Aggressive extraction: loop through all keys to catch spaces or weird casing
          for (const key in req.body) {
              const cleanKey = key.toLowerCase().trim();
              if (['messagebody', 'message', 'text', 'body', 'sms', 'content', 'raw'].includes(cleanKey)) {
                  smsText = req.body[key];
              }
              if (['sender', 'title', 'from', 'source', 'origin'].includes(cleanKey)) {
                  sender = req.body[key];
              }
              if (['academyid', 'id', 'academy'].includes(cleanKey) && !academyId) {
                  academyId = req.body[key];
              }
          }
      }
      
      // Fallback to query parameters if body is empty
      if (!smsText && req.query) {
          for (const key in req.query) {
              const cleanKey = key.toLowerCase().trim();
              if (['messagebody', 'message', 'text', 'sms', 'body', 'content'].includes(cleanKey)) {
                  smsText = req.query[key] as string;
              }
          }
      }
      if (sender === 'Unknown' && req.query) {
          for (const key in req.query) {
              const cleanKey = key.toLowerCase().trim();
              if (['sender', 'title', 'from', 'source'].includes(cleanKey)) {
                  sender = req.query[key] as string;
              }
          }
      }
                         
      const keyword = (req.body && req.body.keyword) || req.query.keyword || '';
      const messageBody = keyword ? `[${keyword}] ${smsText}` : smsText;

      // 3. Relax Validation: Do not return early. Just wrap Firestore logic.
      if (academyId && messageBody && messageBody.trim() !== '') {
        console.log(`[Webhook Processing] Academy: ${academyId}`);
        console.log(`[Webhook Processing] Sender: ${sender}`);
        console.log(`[Webhook Processing] Message: ${messageBody}`);

        const getOnlyDigits = (str: string) => (str || "").toString().replace(/\D/g, "");
        const sanitizedMessage = getOnlyDigits(messageBody);
        console.log(`[Webhook Processing] Sanitized Message (Digits Only): ${sanitizedMessage}`);

        // --- DUPLICATE CHECK 1: EXACT SMS MATCH ---
        const logsRef = collection(db, 'Academies', academyId, 'Bank_SMS_Logs');
        console.log(`[Webhook Query] Checking for exact SMS duplicate in Bank_SMS_Logs...`);
        const exactSmsQuery = query(logsRef, where('messageBody', '==', messageBody));
        const exactSmsSnap = await getDocs(exactSmsQuery);
        
        if (!exactSmsSnap.empty) {
          console.warn(`[Webhook Match] Rejected! Exact SMS already exists. Marking as Duplicate.`);
          await addDoc(logsRef, {
            senderNumber: sender || 'Unknown',
            messageBody: messageBody,
            status: 'Duplicate',
            receivedAt: serverTimestamp()
          });
          console.log('=============================================\n');
          return res.status(200).json({ success: true, message: 'Duplicate SMS ignored' });
        }

        // --- DUPLICATE CHECK 2: ALREADY APPROVED TID MATCH ---
        console.log(`[Webhook Query] Checking Approved_Students for already used TIDs...`);
        const approvedRef = collection(db, 'Academies', academyId, 'Approved_Students');
        const approvedSnapshot = await getDocs(approvedRef);
        
        let isDuplicateTID = false;
        let duplicateOfName = '';

        for (const appDoc of approvedSnapshot.docs) {
          const appData = appDoc.data();
          const appTID = getOnlyDigits(appData.transactionId || '');
          if (appTID && sanitizedMessage.includes(appTID)) {
            isDuplicateTID = true;
            duplicateOfName = appData.fullName || 'Unknown Student';
            break;
          }
        }

        if (isDuplicateTID) {
          console.warn(`[Webhook Match] Rejected! TID is already used by an approved student (${duplicateOfName}). Marking as Duplicate.`);
          await addDoc(logsRef, {
            senderNumber: sender || 'Unknown',
            messageBody: messageBody,
            status: 'Duplicate',
            receivedAt: serverTimestamp()
          });
          console.log('=============================================\n');
          return res.status(200).json({ success: true, message: 'Duplicate TID ignored' });
        }

        // --- UNIQUE HANDLING: FIND PENDING MATCH ---
        console.log(`[Webhook Query] Fetching Pending_Students for academy: ${academyId}`);
        const pendingRef = collection(db, 'Academies', academyId, 'Pending_Students');
        const pendingSnapshot = await getDocs(pendingRef);
        console.log(`[Webhook Query] Found ${pendingSnapshot.size} pending students`);
        
        let matchedStudent: any = null;
        let matchedStudentDoc: any = null;

        for (const docSnap of pendingSnapshot.docs) {
          const student = docSnap.data();
          const studentTID = getOnlyDigits(student.transactionId || '');
          
          if (studentTID && sanitizedMessage.includes(studentTID)) {
            console.log(`[Webhook Match] Confirmed! Found unique match with TID: ${student.transactionId}`);
            matchedStudent = student;
            matchedStudentDoc = docSnap;
            break; // Found our match
          }
        }

        const batch = writeBatch(db);

        if (matchedStudent) {
          console.log(`[Webhook Action] Auto-Approving student: ${matchedStudent.fullName}`);
          
          // 1. Save SMS as Claimed
          const smsDocRef = doc(logsRef);
          batch.set(smsDocRef, {
            senderNumber: sender || 'Unknown',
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
          console.log(`[Webhook Success] Successfully committed batch for ${matchedStudent.fullName}`);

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
                }).catch(e => console.error("[Webhook Email Error] Failed to send email:", e));
              }
            }
          } catch (e) {
            console.error("[Webhook Settings Error] Error fetching settings for email:", e);
          }

        } else {
          // No match found, save as Unclaimed
          console.log(`[Webhook Action] No match found. Saving SMS as Unclaimed.`);
          await addDoc(logsRef, {
            senderNumber: sender || 'Unknown',
            messageBody: messageBody,
            status: 'Unclaimed',
            receivedAt: serverTimestamp()
          });
        }
      } else {
        console.log("[Webhook Warning] Missing academyId or messageBody. Skipping Firestore logic.");
      }

      console.log('=============================================\n');
      // 4. ALWAYS RETURN 200 OK
      return res.status(200).json({ success: true });
    } catch (error: any) {
      console.error('\n[Webhook FATAL Error]:', error);
      console.error('Stack trace:', error.stack);
      console.log('=============================================\n');
      // ALWAYS RETURN 200 OK even on error to prevent Android app from crashing
      return res.status(200).json({ success: true, error: error.message });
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

  // New Endpoint: Form Submission & Race Condition Fix
  app.post('/api/student/apply', async (req, res) => {
    console.log("--- NEW STUDENT APPLICATION RECEIVED ---", req.body);
    try {
      const { academyId, name, email, whatsappNumber, courseName, feeAmount, transactionId } = req.body;

      if (!academyId || !name || !whatsappNumber || !courseName || !transactionId) {
        return res.status(400).json({ error: 'Missing required fields' });
      }

      console.log(`\n[Student Apply] New application for Academy: ${academyId}`);
      console.log(`[Student Apply] Name: ${name}, TID: ${transactionId}`);

      // 1. PREPARATION: SANITIZE TID
      const getOnlyDigits = (str: string) => (str || "").toString().replace(/\D/g, "");
      const studentTidDigits = getOnlyDigits(transactionId);
      console.log(`[Student Apply] Sanitized TID (Digits Only): ${studentTidDigits}`);

      const studentData = {
        name: name.trim(),
        fullName: name.trim(),
        email: email?.trim() || '',
        whatsappNumber: whatsappNumber.trim(),
        courseName: courseName.trim(),
        feeAmount: Number(feeAmount) || 0,
        transactionId: studentTidDigits,
        appliedAt: serverTimestamp()
      };

      // STEP 1: CHECK ALREADY APPROVED STUDENTS (Duplicate Prevention)
      console.log(`[Student Apply] STEP 1: Checking Approved_Students for duplicate TID...`);
      const approvedRef = collection(db, 'Academies', academyId, 'Approved_Students');
      const approvedSnapshot = await getDocs(approvedRef);
      
      let isAlreadyApproved = false;
      for (const docSnap of approvedSnapshot.docs) {
        const appData = docSnap.data();
        const appTidDigits = getOnlyDigits(appData.transactionId || '');
        if (appTidDigits && appTidDigits === studentTidDigits) {
          isAlreadyApproved = true;
          break;
        }
      }

      if (isAlreadyApproved) {
        console.warn(`[Student Apply] Rejected! TID ${studentTidDigits} is already used by an Approved student.`);
        const pendingRef = collection(db, 'Academies', academyId, 'Pending_Students');
        await addDoc(pendingRef, {
          ...studentData,
          status: 'Duplicate_TID (Already Approved)'
        });
        return res.status(200).json({ success: true, message: "Application saved as Pending (Already Approved TID)" });
      }

      // STEP 2: CHECK ALREADY CLAIMED SMS LOGS
      console.log(`[Student Apply] STEP 2: Checking Bank_SMS_Logs for already Claimed SMS...`);
      const logsRef = collection(db, 'Academies', academyId, 'Bank_SMS_Logs');
      const logsSnapshot = await getDocs(logsRef);
      
      let isAlreadyClaimed = false;
      for (const docSnap of logsSnapshot.docs) {
        const logData = docSnap.data();
        const status = logData.status || '';
        if (status.startsWith('Claimed')) {
          const msgBodyDigits = getOnlyDigits(logData.messageBody || '');
          if (msgBodyDigits && msgBodyDigits.includes(studentTidDigits)) {
            isAlreadyClaimed = true;
            break;
          }
        }
      }

      if (isAlreadyClaimed) {
        console.warn(`[Student Apply] Rejected! TID ${studentTidDigits} is already found in a Claimed SMS log.`);
        const pendingRef = collection(db, 'Academies', academyId, 'Pending_Students');
        await addDoc(pendingRef, {
          ...studentData,
          status: 'Duplicate_TID (Already Claimed)'
        });
        return res.status(200).json({ success: true, message: "Application saved as Pending (Already Claimed SMS)" });
      }

      // STEP 3: SEARCH UNCLAIMED SMS & AUTO-APPROVE
      console.log(`[Student Apply] STEP 3: Fetching Unclaimed SMS logs for auto-approval...`);
      const unclaimedQuery = query(logsRef, where('status', '==', 'Unclaimed'));
      const smsSnapshot = await getDocs(unclaimedQuery);
      
      console.log(`[Student Apply] Found ${smsSnapshot.size} Unclaimed SMS logs.`);

      let matchedLogDoc: any = null;

      for (const docSnap of smsSnapshot.docs) {
        const logData = docSnap.data();
        const msgBodyDigits = getOnlyDigits(logData.messageBody || '');
        
        console.log(`\n[Student Apply] --- Checking Log ID: ${docSnap.id} ---`);
        console.log(`[Student Apply] Original Msg: ${logData.messageBody}`);
        console.log(`[Student Apply] Sanitized Msg (Digits Only): ${msgBodyDigits}`);
        console.log(`[Student Apply] Looking for TID: ${studentTidDigits}`);
        
        if (msgBodyDigits.includes(studentTidDigits)) {
          console.log(`[Student Apply] >>> MATCH FOUND! <<<`);
          matchedLogDoc = docSnap;
          break;
        } else {
          console.log(`[Student Apply] No match for this log.`);
        }
      }

      if (matchedLogDoc) {
        // MATCH FOUND
        console.log(`[Student Apply] Match found in Unclaimed SMS! Auto-Approving.`);
        const batch = writeBatch(db);
        
        // a) Update SMS log status to "Claimed by [Student Name]"
        batch.update(matchedLogDoc.ref, {
          status: `Claimed by ${studentData.name}`
        });

        // b) Save student directly to Approved_Students with status "Approved"
        const admissionId = `ADM-${Math.floor(1000 + Math.random() * 9000)}`;
        const newApprovedRef = doc(collection(db, 'Academies', academyId, 'Approved_Students'));
        
        batch.set(newApprovedRef, {
          ...studentData,
          status: 'Approved',
          admissionId,
          approvedAt: serverTimestamp(),
          matchedLogId: matchedLogDoc.id
        });

        await batch.commit();

        // Try to send email asynchronously
        try {
          const settingsRef = doc(db, 'Academies', academyId, 'Settings', 'General');
          const settingsSnap = await getDoc(settingsRef);
          if (settingsSnap.exists()) {
            const settings = settingsSnap.data();
            if (studentData.email && settings.appsScriptUrl) {
              fetch(settings.appsScriptUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  action: 'sendApprovalEmail',
                  email: studentData.email,
                  fullName: studentData.fullName,
                  courseName: studentData.courseName,
                  welcomeMessage: settings.welcomeMessage || '',
                  classLink: settings.classLink || ''
                })
              }).catch(e => console.error("[Student Apply Email Error] Failed to send email:", e));
            }
          }
        } catch (e) {
          console.error("[Student Apply Settings Error] Error fetching settings for email:", e);
        }

        // c) Return 200 OK
        return res.status(200).json({ success: true, message: "Auto-Approved successfully!" });
      }

      // FINAL FALLBACK: DEFAULT PENDING (No Match)
      console.log(`[Student Apply] FINAL FALLBACK: No matching SMS found. Saving as Pending.`);
      const pendingRef = collection(db, 'Academies', academyId, 'Pending_Students');
      await addDoc(pendingRef, {
        ...studentData,
        status: 'Pending'
      });

      return res.status(200).json({ success: true, message: "Application submitted as Pending." });

    } catch (error: any) {
      console.error('\n[Student Apply FATAL Error]:', error);
      return res.status(500).json({ error: 'Internal Server Error', details: error.message });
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
