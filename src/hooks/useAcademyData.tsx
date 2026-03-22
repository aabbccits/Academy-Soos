import { useState, useEffect } from 'react';
import { collection, addDoc, onSnapshot, serverTimestamp, query, orderBy, doc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../services/firebase';
import { useAuth } from '../context/AuthContext';
import { Course, ClassSetting, AllowedBank, Student, BankSmsLog } from '../database';

export function useAcademyData() {
  const { currentUser } = useAuth();
  const [courses, setCourses] = useState<Course[]>([]);
  const [pendingStudents, setPendingStudents] = useState<any[]>([]);
  const [approvedStudents, setApprovedStudents] = useState<any[]>([]);
  const [rejectedStudents, setRejectedStudents] = useState<any[]>([]);
  const [smsLogs, setSmsLogs] = useState<BankSmsLog[]>([]);
  const [academySettings, setAcademySettings] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Helper to get collection ref scoped to the current academy (tenant)
  const getCollectionRef = (collectionName: string) => {
    if (!currentUser?.uid) throw new Error("User not authenticated");
    return collection(db, 'Academies', currentUser.uid, collectionName);
  };

  // Real-time listener for Active_Courses
  useEffect(() => {
    if (!currentUser?.uid) {
      setCourses([]);
      setLoading(false);
      return;
    }

    const coursesRef = collection(db, 'Academies', currentUser.uid, 'Active_Courses');
    const q = query(coursesRef, orderBy('createdAt', 'desc'));

    const unsubscribeCourses = onSnapshot(q, (snapshot) => {
      const coursesData: Course[] = [];
      snapshot.forEach((doc) => {
        coursesData.push({ id: doc.id, ...doc.data() as object } as Course);
      });
      setCourses(coursesData);
      setLoading(false);
      setError(null);
    }, (err) => {
      console.error("Error fetching courses:", err);
      if (err.message.includes("requires an index")) {
        console.warn("Firestore index required for courses. Fetching without orderBy.");
        onSnapshot(query(coursesRef), (fallbackSnapshot) => {
          const fallbackData: Course[] = [];
          fallbackSnapshot.forEach((doc) => {
            fallbackData.push({ id: doc.id, ...doc.data() as object } as Course);
          });
          fallbackData.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
          setCourses(fallbackData);
          setLoading(false);
          setError(null);
        }, (innerErr) => {
          setError("Database error: " + innerErr.message);
          handleFirestoreError(innerErr, OperationType.LIST, 'Active_Courses');
        });
      } else if (err.message.includes("insufficient permissions") || err.code === 'permission-denied') {
        setError("Access Denied: You don't have permission to view this data. Please try logging out and in again.");
        setLoading(false);
      } else {
        setError("Error: " + err.message);
        setLoading(false);
      }
    });

    const studentsRef = collection(db, 'Academies', currentUser.uid, 'Pending_Students');
    const qStudents = query(studentsRef, orderBy('appliedAt', 'desc'));

    const unsubscribeStudents = onSnapshot(qStudents, (snapshot) => {
      const studentsData: any[] = [];
      snapshot.forEach((doc) => {
        studentsData.push({ id: doc.id, ...doc.data() as object });
      });
      setPendingStudents(studentsData);
    }, (err) => {
      console.error("Error fetching students:", err);
      if (err.message.includes("requires an index")) {
        console.warn("Firestore index required for students. Fetching without orderBy.");
        const fallbackQuery = query(studentsRef);
        onSnapshot(fallbackQuery, (fallbackSnapshot) => {
          const fallbackData: any[] = [];
          fallbackSnapshot.forEach((doc) => {
            fallbackData.push({ id: doc.id, ...doc.data() as object });
          });
          fallbackData.sort((a, b) => (b.appliedAt?.toMillis() || 0) - (a.appliedAt?.toMillis() || 0));
          setPendingStudents(fallbackData);
        }, (innerErr) => handleFirestoreError(innerErr, OperationType.LIST, 'Pending_Students'));
      } else if (err.message.includes("insufficient permissions") || err.code === 'permission-denied') {
        setError("Access Denied: You don't have permission to view students.");
      } else {
        handleFirestoreError(err, OperationType.LIST, 'Pending_Students');
      }
    });

    const approvedRef = collection(db, 'Academies', currentUser.uid, 'Approved_Students');
    const unsubscribeApproved = onSnapshot(approvedRef, (snapshot) => {
      const data: any[] = [];
      snapshot.forEach((doc) => data.push({ id: doc.id, ...doc.data() as object }));
      setApprovedStudents(data);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'Approved_Students'));

    const rejectedRef = collection(db, 'Academies', currentUser.uid, 'Rejected_Students');
    const unsubscribeRejected = onSnapshot(rejectedRef, (snapshot) => {
      const data: any[] = [];
      snapshot.forEach((doc) => data.push({ id: doc.id, ...doc.data() as object }));
      setRejectedStudents(data);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'Rejected_Students'));

    const smsLogsRef = collection(db, 'Academies', currentUser.uid, 'Bank_SMS_Logs');
    const qSmsLogs = query(smsLogsRef, orderBy('receivedAt', 'desc'));
    const unsubscribeSmsLogs = onSnapshot(qSmsLogs, (snapshot) => {
      const data: BankSmsLog[] = [];
      snapshot.forEach((doc) => data.push({ id: doc.id, ...doc.data() as object } as BankSmsLog));
      setSmsLogs(data);
    }, (err) => {
      console.error("Error fetching SMS logs:", err);
      if (err.message.includes("requires an index")) {
        onSnapshot(query(smsLogsRef), (fallbackSnapshot) => {
          const fallbackData: BankSmsLog[] = [];
          fallbackSnapshot.forEach((doc) => fallbackData.push({ id: doc.id, ...doc.data() as object } as BankSmsLog));
          fallbackData.sort((a, b) => (b.receivedAt?.toMillis() || 0) - (a.receivedAt?.toMillis() || 0));
          setSmsLogs(fallbackData);
        }, (innerErr) => handleFirestoreError(innerErr, OperationType.LIST, 'Bank_SMS_Logs'));
      } else if (err.message.includes("insufficient permissions") || err.code === 'permission-denied') {
        setError("Access Denied: You don't have permission to view SMS logs.");
      } else {
        handleFirestoreError(err, OperationType.LIST, 'Bank_SMS_Logs');
      }
    });

    const academyRef = doc(db, 'Academies', currentUser.uid);
    const unsubscribeSettings = onSnapshot(academyRef, (doc) => {
      if (doc.exists()) {
        setAcademySettings(doc.data());
      }
    });

    return () => {
      unsubscribeCourses();
      unsubscribeStudents();
      unsubscribeApproved();
      unsubscribeRejected();
      unsubscribeSmsLogs();
      unsubscribeSettings();
    };
  }, [currentUser]);

  const addCourse = async (courseData: Omit<Course, 'id' | 'createdAt'>) => {
    try {
      const ref = getCollectionRef('Active_Courses');
      await addDoc(ref, {
        ...courseData,
        createdAt: serverTimestamp()
      });
    } catch (err: any) {
      console.error("Error adding course:", err);
      throw err;
    }
  };

  const addClassSetting = async (settingData: Omit<ClassSetting, 'id' | 'updatedAt'>) => {
    try {
      const ref = getCollectionRef('Class_Settings');
      await addDoc(ref, {
        ...settingData,
        updatedAt: serverTimestamp()
      });
    } catch (err: any) {
      console.error("Error adding class setting:", err);
      throw err;
    }
  };

  const addAllowedBank = async (bankData: Omit<AllowedBank, 'id' | 'addedAt'>) => {
    try {
      const ref = getCollectionRef('Allowed_Banks');
      await addDoc(ref, {
        ...bankData,
        addedAt: serverTimestamp()
      });
    } catch (err: any) {
      console.error("Error adding allowed bank:", err);
      throw err;
    }
  };

  const addBankSmsLog = async (logData: { sender: string; messageBody: string }) => {
    try {
      const ref = getCollectionRef('Bank_SMS_Logs');
      await addDoc(ref, {
        ...logData,
        status: 'Unclaimed',
        receivedAt: serverTimestamp()
      });
    } catch (err: any) {
      console.error("Error adding bank sms log:", err);
      throw err;
    }
  };

  return {
    courses,
    students: [...pendingStudents, ...approvedStudents, ...rejectedStudents],
    pendingStudents,
    approvedStudents,
    rejectedStudents,
    smsLogs,
    academySettings,
    loading,
    error,
    addCourse,
    addClassSetting,
    addAllowedBank,
    addBankSmsLog
  };
}
