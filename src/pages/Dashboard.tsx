import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useAcademyData } from '../hooks/useAcademyData';
import { CheckCircle, XCircle, Clock, LogOut, Search, Filter, Settings, MessageSquare, Zap, Copy, Mail, ExternalLink, Menu, Users, FileText, Smartphone } from 'lucide-react';
import { writeBatch, doc, collection, serverTimestamp, updateDoc, Timestamp } from 'firebase/firestore';
import { db } from '../services/firebase';

export default function Dashboard() {
  const { currentUser, logout } = useAuth();
  const { courses, students, pendingStudents, approvedStudents, rejectedStudents, smsLogs, academySettings, loading, error, addCourse, addBankSmsLog } = useAcademyData();
  
  const [activeTab, setActiveTab] = useState<'Pending' | 'Approved' | 'Rejected' | 'Settings' | 'SMS Logs'>('Pending');
  const [newCourseName, setNewCourseName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [smsSender, setSmsSender] = useState('');
  const [smsBody, setSmsBody] = useState('');
  const [isSimulating, setIsSimulating] = useState(false);

  // Settings state
  const [appsScriptUrl, setAppsScriptUrl] = useState(academySettings?.appsScriptUrl || '');
  const [welcomeMessage, setWelcomeMessage] = useState(academySettings?.welcomeMessage || 'Congratulations! Your admission is confirmed.');
  const [classLink, setClassLink] = useState(academySettings?.classLink || '');
  const [googleSheetId, setGoogleSheetId] = useState(academySettings?.googleSheetId || '');
  const [isSyncingSheet, setIsSyncingSheet] = useState(false);

  // Update settings state when academySettings changes
  React.useEffect(() => {
    if (academySettings) {
      setAppsScriptUrl(academySettings.appsScriptUrl || '');
      setWelcomeMessage(academySettings.welcomeMessage || 'Congratulations! Your admission is confirmed.');
      setClassLink(academySettings.classLink || '');
      setGoogleSheetId(academySettings.googleSheetId || '');
    }
  }, [academySettings]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    setIsSubmitting(true);
    try {
      await updateDoc(doc(db, 'Academies', currentUser.uid), {
        appsScriptUrl: appsScriptUrl.trim(),
        welcomeMessage: welcomeMessage.trim(),
        classLink: classLink.trim(),
        googleSheetId: googleSheetId.trim()
      });
      alert("✅ Settings Saved Successfully!");
    } catch (err) {
      alert("❌ Failed to save settings.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const sendApprovalEmail = async (student: any) => {
    if (!appsScriptUrl || !student.email) return;
    
    try {
      await fetch(appsScriptUrl, {
        method: 'POST',
        mode: 'no-cors', // Apps Script requires no-cors for simple POST
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'sendApprovalEmail',
          email: student.email,
          fullName: student.fullName,
          courseName: student.courseName,
          welcomeMessage: welcomeMessage,
          classLink: classLink
        })
      });
    } catch (err) {
      console.error("Failed to send email via Apps Script:", err);
    }
  };

  const handleApprove = async (student: any) => {
    if (!currentUser) return;
    setIsVerifying(true);
    try {
      const batch = writeBatch(db);
      const admissionId = `ADM-${Math.floor(1000 + Math.random() * 9000)}`;

      // 1. Create in Approved_Students
      const approvedRef = doc(collection(db, 'Academies', currentUser.uid, 'Approved_Students'));
      batch.set(approvedRef, {
        ...student,
        status: 'Approved',
        admissionId,
        approvedAt: serverTimestamp()
      });

      // 2. Delete from Pending_Students
      const pendingRef = doc(db, 'Academies', currentUser.uid, 'Pending_Students', student.id!);
      batch.delete(pendingRef);

      await batch.commit();
      
      // Send automation email
      if (student.email && appsScriptUrl) {
        sendApprovalEmail({ ...student, admissionId });
      }

      alert(`✅ Student ${student.fullName} Approved!`);
    } catch (err) {
      console.error("Approval error:", err);
      alert("❌ Failed to approve student.");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleReject = async (student: any) => {
    if (!currentUser) return;
    setIsVerifying(true);
    try {
      const batch = writeBatch(db);

      // 1. Create in Rejected_Students
      const rejectedRef = doc(collection(db, 'Academies', currentUser.uid, 'Rejected_Students'));
      batch.set(rejectedRef, {
        ...student,
        status: 'Rejected',
        rejectedAt: serverTimestamp()
      });

      // 2. Delete from Pending_Students
      const pendingRef = doc(db, 'Academies', currentUser.uid, 'Pending_Students', student.id!);
      batch.delete(pendingRef);

      await batch.commit();
      alert(`❌ Student ${student.fullName} Rejected.`);
    } catch (err) {
      console.error("Rejection error:", err);
      alert("❌ Failed to reject student.");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleAddCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCourseName.trim()) return;
    
    setIsSubmitting(true);
    try {
      await addCourse({ courseName: newCourseName.trim() });
      setNewCourseName('');
    } catch (err) {
      alert("Failed to add course. Check console for details.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSimulateSms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!smsSender.trim() || !smsBody.trim()) return;
    setIsSimulating(true);
    try {
      await addBankSmsLog({ sender: smsSender.trim(), messageBody: smsBody.trim() });
      setSmsSender('');
      setSmsBody('');
      alert("✅ SMS Simulated Successfully!");
    } catch (err) {
      alert("❌ Failed to simulate SMS.");
    } finally {
      setIsSimulating(false);
    }
  };

  const handleSyncGoogleSheet = async () => {
    if (!googleSheetId) {
      alert("⚠️ Please enter your Google Sheet ID in the Settings tab first.");
      setActiveTab('Settings');
      return;
    }
    
    setIsSyncingSheet(true);
    try {
      // Extract ID if user pasted the full URL
      let sheetId = googleSheetId.trim();
      if (sheetId.includes('docs.google.com/spreadsheets/d/')) {
        const match = sheetId.match(/\/d\/([a-zA-Z0-9-_]+)/);
        if (match && match[1]) {
          sheetId = match[1];
        }
      }

      // Fetch data using Google Visualization API (requires sheet to be "Anyone with the link can view")
      const url = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:json&sheet=SMS_Logs`;
      const response = await fetch(url);
      const text = await response.text();
      
      // If it returns HTML (e.g., 404 or private sheet), it will fail here.
      if (text.trim().startsWith('<!DOCTYPE') || text.trim().startsWith('<html')) {
        throw new Error("Received HTML instead of JSON. The sheet might be private or the ID is wrong.");
      }
      
      // Parse the JSON wrapped in the function call
      const startIndex = text.indexOf('{');
      const endIndex = text.lastIndexOf('}');
      
      if (startIndex === -1 || endIndex === -1) {
        throw new Error("Could not find JSON data in the response.");
      }
      
      const jsonString = text.substring(startIndex, endIndex + 1);
      const data = JSON.parse(jsonString);
      
      if (!data.table || !data.table.rows) {
        throw new Error("Invalid data format from Google Sheets");
      }
      
      let newLogsCount = 0;
      const batch = writeBatch(db);
      
      // Get existing logs to avoid duplicates
      const existingLogs = smsLogs.map(log => log.messageBody);
      
      data.table.rows.forEach((row: any) => {
        // A: Date (index 0), B: Sender (index 1), D: Message (index 3)
        const dateCell = row.c[0];
        const sender = row.c[1]?.v || 'Unknown';
        const messageBody = row.c[3]?.v || '';
        
        let receivedAt: any = serverTimestamp();
        if (dateCell) {
          try {
            if (dateCell.f) {
              receivedAt = Timestamp.fromDate(new Date(dateCell.f));
            } else if (dateCell.v && typeof dateCell.v === 'string' && dateCell.v.startsWith('Date(')) {
              const parts = dateCell.v.match(/Date\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/);
              if (parts) {
                receivedAt = Timestamp.fromDate(new Date(
                  parseInt(parts[1]), 
                  parseInt(parts[2]), 
                  parseInt(parts[3]), 
                  parseInt(parts[4]), 
                  parseInt(parts[5]), 
                  parseInt(parts[6])
                ));
              }
            }
          } catch (e) {
            console.error("Date parsing error", e);
          }
        }
        
        if (messageBody && !existingLogs.includes(messageBody)) {
          const logsRef = doc(collection(db, 'Academies', currentUser!.uid, 'Bank_SMS_Logs'));
          batch.set(logsRef, {
            sender: sender,
            messageBody: messageBody,
            status: 'Unclaimed',
            receivedAt: receivedAt,
            source: 'Google Sheet Sync'
          });
          newLogsCount++;
          existingLogs.push(messageBody); // Prevent duplicates in the same batch
        }
      });
      
      if (newLogsCount > 0) {
        await batch.commit();
        alert(`✅ Successfully synced ${newLogsCount} new SMS logs from Google Sheets!`);
      } else {
        alert(`ℹ️ No new SMS logs found in Google Sheets.`);
      }
      
    } catch (err) {
      console.error("Google Sheet Sync Error:", err);
      alert("❌ Failed to sync from Google Sheets.\n\nMake sure:\n1. The Sheet ID is correct.\n2. The Google Sheet is shared as 'Anyone with the link can view'.");
    } finally {
      setIsSyncingSheet(false);
    }
  };

  const runSmartVerification = async () => {
    setIsVerifying(true);
    try {
      const batch = writeBatch(db);
      let matchCount = 0;

      const sanitize = (str: string) => str.replace(/[\s\-,]/g, '').toLowerCase();

      // Get all approved students to check for duplicate transaction IDs
      const approvedTIDs = new Set<string>();
      approvedStudents.forEach(student => {
        if (student.transactionId) {
          approvedTIDs.add(sanitize(student.transactionId));
        }
      });

      const unclaimedLogs = [...smsLogs.filter(log => log.status === 'Unclaimed')];

      for (const student of pendingStudents) {
        const sanitizedTID = sanitize(student.transactionId || '');
        if (!sanitizedTID) continue;

        // CRITICAL SECURITY CHECK: Ensure this transaction ID hasn't been used by an already approved student
        if (approvedTIDs.has(sanitizedTID)) {
          console.log(`Transaction ID ${sanitizedTID} already used. Skipping student ${student.fullName}.`);
          continue;
        }

        const matchedLogIndex = unclaimedLogs.findIndex(log => sanitize(log.messageBody).includes(sanitizedTID));

        if (matchedLogIndex > -1) {
          const matchedLog = unclaimedLogs[matchedLogIndex];
          matchCount++;
          const admissionId = `ADM-${Math.floor(1000 + Math.random() * 9000)}`;

          // 1. Create in Approved_Students
          const approvedRef = doc(collection(db, 'Academies', currentUser!.uid, 'Approved_Students'));
          batch.set(approvedRef, {
            ...student,
            status: 'Approved',
            admissionId,
            approvedAt: serverTimestamp(),
            matchedLogId: matchedLog.id
          });

          // Add to set to prevent duplicate approvals in the same run
          approvedTIDs.add(sanitizedTID);

          // 2. Delete from Pending_Students
          const pendingRef = doc(db, 'Academies', currentUser!.uid, 'Pending_Students', student.id!);
          batch.delete(pendingRef);

          // 3. Update Bank_SMS_Logs
          const logRef = doc(db, 'Academies', currentUser!.uid, 'Bank_SMS_Logs', matchedLog.id!);
          batch.update(logRef, {
            status: `Claimed by ${student.fullName}`
          });

          unclaimedLogs.splice(matchedLogIndex, 1);
          
          // Send automation email if settings are configured
          if (student.email && appsScriptUrl) {
            sendApprovalEmail({ ...student, admissionId });
          }
        }
      }

      if (matchCount > 0) {
        await batch.commit();
        alert(`✅ Verification Complete! Successfully matched and approved ${matchCount} students.`);
      } else {
        alert(`ℹ️ Verification Complete. No new matches found.`);
      }
    } catch (err) {
      console.error("Verification error:", err);
      alert("❌ Error running verification engine.");
    } finally {
      setIsVerifying(false);
    }
  };

  // Filter students based on status
  // Note: students array now contains all students, but we also have pendingStudents, approvedStudents, rejectedStudents directly from hook
  const displayedStudents = activeTab === 'Pending' ? pendingStudents 
                          : activeTab === 'Approved' ? approvedStudents 
                          : rejectedStudents;

  const getCourseName = (courseId: string) => {
    const course = courses.find(c => c.id === courseId);
    return course ? course.courseName : 'Unknown Course';
  };

  const formatDate = (timestamp: any) => {
    if (!timestamp || !timestamp.toDate) return 'Just now';
    return timestamp.toDate().toLocaleDateString('en-US', {
      year: 'numeric', month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans flex">
      {/* Sidebar */}
      <aside className="w-64 bg-white border-r border-slate-200 flex flex-col fixed inset-y-0 left-0 z-20">
        <div className="p-6 border-b border-slate-200 flex items-center gap-3">
          <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center">
            <span className="text-white font-bold text-xl">A</span>
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 leading-none">Admin</h1>
            <p className="text-xs text-slate-500 mt-1 font-mono truncate w-32" title={currentUser?.uid}>{currentUser?.uid}</p>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-2 overflow-y-auto">
          <button
            onClick={() => setActiveTab('Pending')}
            className={`w-full flex items-center gap-3 px-4 py-3 text-sm font-medium rounded-xl transition-all ${
              activeTab === 'Pending' 
                ? 'bg-indigo-50 text-indigo-700' 
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Clock className="w-5 h-5" />
            Pending Students
            {pendingStudents.length > 0 && (
              <span className="ml-auto bg-indigo-100 text-indigo-600 py-0.5 px-2 rounded-full text-xs">{pendingStudents.length}</span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('Approved')}
            className={`w-full flex items-center gap-3 px-4 py-3 text-sm font-medium rounded-xl transition-all ${
              activeTab === 'Approved' 
                ? 'bg-emerald-50 text-emerald-700' 
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <CheckCircle className="w-5 h-5" />
            Approved
          </button>

          <button
            onClick={() => setActiveTab('Rejected')}
            className={`w-full flex items-center gap-3 px-4 py-3 text-sm font-medium rounded-xl transition-all ${
              activeTab === 'Rejected' 
                ? 'bg-rose-50 text-rose-700' 
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <XCircle className="w-5 h-5" />
            Rejected
          </button>

          <button
            onClick={() => setActiveTab('SMS Logs')}
            className={`w-full flex items-center gap-3 px-4 py-3 text-sm font-medium rounded-xl transition-all ${
              activeTab === 'SMS Logs' 
                ? 'bg-indigo-50 text-indigo-700' 
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <MessageSquare className="w-5 h-5" />
            SMS Logs
          </button>
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2">
          <button
            onClick={() => setActiveTab('Settings')}
            className={`w-full flex items-center gap-3 px-4 py-3 text-sm font-medium rounded-xl transition-all ${
              activeTab === 'Settings' 
                ? 'bg-slate-100 text-slate-900' 
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Settings className="w-5 h-5" />
            Settings
          </button>
          
          <button 
            onClick={logout} 
            className="w-full flex items-center gap-3 px-4 py-3 text-sm font-medium text-rose-600 hover:bg-rose-50 rounded-xl transition-colors"
          >
            <LogOut className="w-5 h-5" />
            Logout
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 ml-64 flex flex-col min-h-screen">
        {/* Top Header */}
        <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
          <div className="px-8 py-4 flex justify-between items-center">
            <h2 className="text-xl font-bold text-slate-800">
              {activeTab === 'Pending' && 'Pending Verification'}
              {activeTab === 'Approved' && 'Approved Students'}
              {activeTab === 'Rejected' && 'Rejected Applications'}
              {activeTab === 'SMS Logs' && 'Bank SMS Logs'}
              {activeTab === 'Settings' && 'Academy Settings'}
            </h2>
            <button 
              onClick={() => {
                const link = `${window.location.origin}/#/apply/${currentUser?.uid}`;
                navigator.clipboard.writeText(link);
                alert("✅ Registration Link Copied!\nShare this with your students.");
              }}
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700 transition-colors shadow-sm"
            >
              <Copy className="w-4 h-4" />
              Copy Registration Link
            </button>
          </div>
        </header>

        <main className="flex-1 p-8">
          
          {/* Student Records Section */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden mb-8">
            <div className="px-6 py-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <h2 className="text-lg font-semibold text-slate-900">Student Records</h2>
                {activeTab === 'Pending' && (
                  <button 
                    onClick={runSmartVerification}
                    disabled={isVerifying || pendingStudents.length === 0}
                    className="inline-flex items-center gap-2 px-3 py-1.5 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
                  >
                    <Zap className="w-4 h-4" />
                    {isVerifying ? 'Verifying...' : 'Run Verification Engine ⚙️'}
                  </button>
                )}
              </div>
            </div>

          {activeTab === 'Settings' ? (
            <div className="bg-white rounded-2xl p-8 border border-slate-200 shadow-sm animate-in fade-in slide-in-from-bottom-4 duration-300">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-12 h-12 rounded-full bg-indigo-50 flex items-center justify-center text-indigo-600">
                  <Settings className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-slate-900">Automation Settings</h2>
                  <p className="text-sm text-slate-500">Configure your Google Apps Script and Email automation</p>
                </div>
              </div>

              <form onSubmit={handleSaveSettings} className="space-y-6">
                {/* API Integration & Webhook */}
                <div className="bg-slate-50 p-6 rounded-xl border border-slate-200">
                  <h3 className="text-md font-bold text-slate-800 mb-4 flex items-center gap-2">
                    <Zap className="w-5 h-5 text-indigo-600" />
                    Mobile & SMS Webhook Integration
                  </h3>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-4">
                      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
                        <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-2">SMS Webhook URL (For Mobile App)</span>
                        <div className="flex items-center justify-between gap-3 bg-slate-50 p-2 border border-slate-200 rounded-lg">
                          <code className="text-xs text-indigo-600 break-all font-mono font-bold">
                            {window.location.origin}/api/webhook/sms
                          </code>
                          <button 
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(`${window.location.origin}/api/webhook/sms`);
                              alert("✅ SMS Webhook URL copied!");
                            }}
                            className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-md transition-colors flex-shrink-0"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="mt-3 space-y-1">
                          <p className="text-[10px] text-slate-400 font-bold uppercase">Required JSON Body:</p>
                          <code className="text-[11px] block bg-slate-100 p-2 rounded text-slate-700">
                            {`{"academyId": "${currentUser?.uid}", "sender": "%SMSRN", "messageBody": "%SMSRB"}`}
                          </code>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
                        <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-2">Admission Webhook (For Google Forms)</span>
                        <div className="flex items-center justify-between gap-3 bg-slate-50 p-2 border border-slate-200 rounded-lg">
                          <code className="text-xs text-emerald-600 break-all font-mono font-bold">
                            {window.location.origin}/api/webhook/admission
                          </code>
                          <button 
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(`${window.location.origin}/api/webhook/admission`);
                              alert("✅ Admission Webhook URL copied!");
                            }}
                            className="p-2 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-md transition-colors flex-shrink-0"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="mt-3 space-y-1">
                          <p className="text-[10px] text-slate-400 font-bold uppercase">Required JSON Body:</p>
                          <code className="text-[11px] block bg-slate-100 p-2 rounded text-slate-700">
                            {`{"academyId": "${currentUser?.uid}", "fullName": "...", "whatsappNumber": "...", "courseName": "...", "transactionId": "..."}`}
                          </code>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">Google Apps Script Web App URL</label>
                  <input 
                    id="appsScriptUrl"
                    name="appsScriptUrl"
                    type="url" 
                    value={appsScriptUrl}
                    onChange={(e) => setAppsScriptUrl(e.target.value)}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-mono text-sm"
                  />
                  <p className="text-xs text-slate-400 mt-2 italic">Required for sending automatic "Congratulations" emails.</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-2">Welcome Message</label>
                    <textarea 
                      id="welcomeMessage"
                      name="welcomeMessage"
                      value={welcomeMessage}
                      onChange={(e) => setWelcomeMessage(e.target.value)}
                      rows={4}
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-sm"
                      placeholder="Enter the message students will receive on approval..."
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-2">Class/Group Link</label>
                    <input 
                      id="classLink"
                      name="classLink"
                      type="url" 
                      value={classLink}
                      onChange={(e) => setClassLink(e.target.value)}
                      placeholder="https://chat.whatsapp.com/..."
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-sm"
                    />
                    <p className="text-xs text-slate-400 mt-2 italic">This link will be included in the approval email.</p>
                  </div>

                  <div className="pt-4 border-t border-slate-200">
                    <label className="block text-sm font-bold text-slate-700 mb-2">Google Sheet ID (For Manual Sync)</label>
                    <input 
                      id="googleSheetId"
                      name="googleSheetId"
                      type="text" 
                      value={googleSheetId}
                      onChange={(e) => setGoogleSheetId(e.target.value)}
                      placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms"
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500 outline-none transition-all text-sm"
                    />
                    <p className="text-xs text-slate-400 mt-2 italic">
                      To pull data directly from Google Sheets, paste your Sheet ID here. 
                      <strong> Important:</strong> Your Google Sheet must be shared as "Anyone with the link can view".
                    </p>
                  </div>
                </div>

                <div className="flex justify-between items-center">
                  <button 
                    type="button"
                    onClick={async () => {
                      if (!appsScriptUrl) return alert("Please enter Apps Script URL first.");
                      setIsSubmitting(true);
                      try {
                        await fetch(appsScriptUrl, {
                          method: 'POST',
                          mode: 'no-cors',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            action: 'testEmail',
                            email: currentUser?.email,
                            fullName: 'Admin Test'
                          })
                        });
                        alert("✅ Test request sent! Check your email (and spam folder).");
                      } catch (err) {
                        alert("❌ Failed to send test email.");
                      } finally {
                        setIsSubmitting(false);
                      }
                    }}
                    className="text-indigo-600 text-sm font-semibold hover:underline"
                  >
                    Send Test Email to Myself
                  </button>
                  <button 
                    type="submit" 
                    disabled={isSubmitting}
                    className="bg-indigo-600 text-white px-8 py-3 rounded-xl font-bold hover:bg-indigo-700 transition-all shadow-md disabled:opacity-50"
                  >
                    {isSubmitting ? 'Saving...' : 'Save Automation Settings'}
                  </button>
                </div>
              </form>
            </div>
          ) : activeTab === 'SMS Logs' ? (
            <div className="space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-300">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-lg font-bold text-slate-800">Bank SMS Logs</h3>
                <button 
                  onClick={handleSyncGoogleSheet}
                  disabled={isSyncingSheet}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-bold hover:bg-emerald-700 transition-colors shadow-sm disabled:opacity-50"
                >
                  {isSyncingSheet ? (
                    <span className="animate-pulse">Syncing...</span>
                  ) : (
                    <>
                      <Zap className="w-4 h-4" />
                      Pull from Google Sheet
                    </>
                  )}
                </button>
              </div>
              <div className="overflow-x-auto bg-white rounded-xl border border-slate-200 shadow-sm">
                <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500 font-semibold">
                    <th className="px-6 py-4">Sender</th>
                    <th className="px-6 py-4">Message</th>
                    <th className="px-6 py-4">Received At</th>
                    <th className="px-6 py-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {smsLogs.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-6 py-12 text-center text-slate-500">
                        No SMS logs found. Send test data from your mobile app.
                      </td>
                    </tr>
                  ) : (
                    smsLogs.sort((a, b) => (b.receivedAt?.toMillis?.() || 0) - (a.receivedAt?.toMillis?.() || 0)).map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50 transition-colors">
                        <td className="px-6 py-4">
                          <div className="font-bold text-slate-900">{log.sender}</div>
                        </td>
                        <td className="px-6 py-4">
                          <div className="text-sm text-slate-600 max-w-md truncate" title={log.messageBody}>
                            {log.messageBody}
                          </div>
                        </td>
                        <td className="px-6 py-4 text-sm text-slate-500">
                          {formatDate(log.receivedAt)}
                        </td>
                        <td className="px-6 py-4">
                          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                            log.status === 'Matched' 
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-100' 
                              : 'bg-amber-50 text-amber-700 border-amber-100'
                          }`}>
                            {log.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500 font-semibold">
                  <th className="px-6 py-4">Student Name</th>
                  <th className="px-6 py-4">Course</th>
                  <th className="px-6 py-4">Fee Details</th>
                  <th className="px-6 py-4">Date Applied</th>
                  {activeTab === 'Pending' && <th className="px-6 py-4 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-12 text-center text-slate-500">
                      <div className="flex justify-center items-center gap-2">
                        <div className="w-5 h-5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
                        Loading records...
                      </div>
                    </td>
                  </tr>
                ) : displayedStudents.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-16 text-center">
                      <div className="flex flex-col items-center justify-center text-slate-500">
                        <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mb-4">
                          <Search className="w-8 h-8 text-slate-400" />
                        </div>
                        <p className="text-lg font-medium text-slate-900">No {activeTab.toLowerCase()} students found.</p>
                        <p className="text-sm mt-1">When students apply, they will appear here.</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  displayedStudents.map((student) => (
                    <tr key={student.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-6 py-4">
                        <div className="font-medium text-slate-900">{student.fullName}</div>
                        <div className="text-sm text-slate-500 mt-0.5">{student.email}</div>
                        <div className="text-sm text-slate-500 font-mono mt-0.5">{student.whatsappNumber}</div>
                      </td>
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-100">
                          {student.courseName || getCourseName(student.courseId)}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        <div className="font-medium text-slate-900">Rs. {student.feeAmount?.toLocaleString()}</div>
                        <div className="text-xs text-slate-500 font-mono mt-1 bg-slate-100 px-2 py-1 rounded inline-block">
                          TID: {student.transactionId}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-sm text-slate-500">
                        {formatDate(student.appliedAt)}
                      </td>
                      {activeTab === 'Pending' && (
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button 
                              onClick={() => handleApprove(student)}
                              disabled={isVerifying}
                              className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                              title="Approve"
                            >
                              <CheckCircle className="w-5 h-5" />
                            </button>
                            <button 
                              onClick={() => handleReject(student)}
                              disabled={isVerifying}
                              className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                              title="Reject"
                            >
                              <XCircle className="w-5 h-5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            </div>
          )}
        </div>

        {/* Manual Bank SMS Simulator & Course Management - Only show on Settings tab */}
        {activeTab === 'Settings' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-8 animate-in fade-in slide-in-from-bottom-4 duration-300">
            {/* Manual Bank SMS Simulator */}
            <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-600">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <h2 className="text-lg font-semibold text-slate-900">Simulate Bank SMS</h2>
              </div>
              <form onSubmit={handleSimulateSms} className="space-y-4">
                <div>
                  <input 
                    type="text" 
                    value={smsSender}
                    onChange={(e) => setSmsSender(e.target.value)}
                    placeholder="Sender Name/Number (e.g., MeezanBank)" 
                    className="w-full p-2.5 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-shadow"
                    disabled={isSimulating}
                  />
                </div>
                <div>
                  <textarea 
                    value={smsBody}
                    onChange={(e) => setSmsBody(e.target.value)}
                    placeholder="Paste Bank SMS here..." 
                    rows={3}
                    className="w-full p-2.5 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-shadow resize-none"
                    disabled={isSimulating}
                  />
                </div>
                <button 
                  type="submit" 
                  disabled={isSimulating || !smsSender.trim() || !smsBody.trim()}
                  className="w-full bg-slate-900 text-white px-4 py-2.5 rounded-lg text-sm font-medium hover:bg-slate-800 disabled:opacity-50 transition-colors shadow-sm"
                >
                  {isSimulating ? 'Simulating...' : 'Inject SMS to Database'}
                </button>
              </form>
            </div>

            {/* Add Course Section */}
            <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
              <h2 className="text-lg font-semibold text-slate-900 mb-4">Course Management</h2>
              
              <form onSubmit={handleAddCourse} className="flex gap-4 mb-6">
                <input 
                  type="text" 
                  value={newCourseName}
                  onChange={(e) => setNewCourseName(e.target.value)}
                  placeholder="Enter Course Name (e.g., React Mastery)" 
                  className="flex-1 p-3 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-shadow"
                  disabled={isSubmitting}
                />
                <button 
                  type="submit" 
                  disabled={isSubmitting || !newCourseName.trim()}
                  className="bg-indigo-600 text-white px-6 py-3 rounded-lg font-medium hover:bg-indigo-700 disabled:opacity-50 transition-colors shadow-sm"
                >
                  {isSubmitting ? 'Adding...' : 'Add Course'}
                </button>
              </form>

              <div className="mt-6">
                <h3 className="text-sm font-medium text-slate-500 mb-3 uppercase tracking-wider">Active Courses ({courses.length})</h3>
                {error && <p className="text-rose-600 mb-4 bg-rose-50 p-3 rounded-lg text-sm border border-rose-100">{error}</p>}
                
                {loading ? (
                  <p className="text-slate-500 animate-pulse">Loading courses...</p>
                ) : courses.length === 0 ? (
                  <p className="text-slate-500 italic bg-slate-50 p-4 rounded-lg text-center border border-slate-100">No courses found. Add your first course above!</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-h-48 overflow-y-auto pr-2">
                    {courses.map(course => (
                      <div key={course.id} className="p-4 border border-slate-200 bg-white rounded-xl flex flex-col justify-between hover:shadow-md transition-shadow">
                        <span className="font-semibold text-slate-900">{course.courseName}</span>
                        <span className="text-xs text-slate-400 mt-2">
                          Added: {course.createdAt?.toDate ? course.createdAt.toDate().toLocaleDateString() : 'Just now'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

      </main>

      {/* Impact Stats Cards - Moved to bottom */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-8">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 rounded-full bg-amber-100 flex items-center justify-center text-amber-600">
              <Clock className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Pending Verification</p>
              <h3 className="text-2xl font-bold text-slate-900">{pendingStudents.length}</h3>
            </div>
          </div>
          
          <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600">
              <CheckCircle className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Approved Students</p>
              <h3 className="text-2xl font-bold text-slate-900">{approvedStudents.length}</h3>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm flex items-center gap-4">
            <div className="w-12 h-12 rounded-full bg-rose-100 flex items-center justify-center text-rose-600">
              <XCircle className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-500">Rejected</p>
              <h3 className="text-2xl font-bold text-slate-900">{rejectedStudents.length}</h3>
            </div>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
