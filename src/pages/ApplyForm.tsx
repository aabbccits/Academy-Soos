import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { collection, getDocs, serverTimestamp, query, orderBy, doc, getDoc } from 'firebase/firestore';
import { db } from '../services/firebase';
import { CheckCircle, AlertCircle, Loader2, Send } from 'lucide-react';

export default function ApplyForm() {
  const [searchParams] = useSearchParams();
  const academyId = searchParams.get('id');
  
  const [academyName, setAcademyName] = useState('Academy');
  const [courses, setCourses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    whatsappNumber: '',
    courseName: '',
    feeAmount: '',
    transactionId: ''
  });

  useEffect(() => {
    const fetchData = async () => {
      if (!academyId) {
        setError('Invalid Academy Link. Please contact administration.');
        setLoading(false);
        return;
      }

      try {
        // 1. Fetch Academy Name (Might fail if security rules restrict public read)
        try {
          const academyRef = doc(db, 'Academies', academyId);
          const academySnap = await getDoc(academyRef);
          if (academySnap.exists()) {
            setAcademyName(academySnap.data().academyName || 'Academy');
          }
        } catch (nameErr) {
          console.warn("Could not fetch academy name (likely restricted by security rules). Defaulting to 'Academy'.");
          // We don't throw here, we just fallback to the default 'Academy' name
        }

        // 2. Fetch Courses dynamically from Active_Courses
        const coursesRef = collection(db, 'Academies', academyId, 'Active_Courses');
        try {
          const q = query(coursesRef, orderBy('createdAt', 'desc'));
          const snapshot = await getDocs(q);
          const coursesList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
          setCourses(coursesList);
        } catch (indexErr: any) {
          // Fallback if index is missing
          const snapshot = await getDocs(coursesRef);
          const coursesList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
          setCourses(coursesList);
        }
      } catch (err: any) {
        console.error("Error fetching form data:", err);
        setError('Failed to load the form. Please check your internet connection.');
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [academyId]);

  const sanitizeWhatsApp = (number: string) => {
    // Remove all spaces, dashes, and brackets
    let cleaned = number.replace(/[\s\-\(\)]/g, '');
    
    if (cleaned.startsWith('03')) {
      // Replace leading 0 with +92
      cleaned = '+92' + cleaned.substring(1);
    } else if (cleaned.startsWith('92')) {
      // Prepend +
      cleaned = '+' + cleaned;
    } else if (!cleaned.startsWith('+92') && cleaned.length > 0) {
      // If it doesn't start with +92 and isn't empty, we might just leave it or prepend +92 depending on rules.
      // The prompt says: "If it already starts with +92, keep it as is."
      // We will assume other formats are kept as is.
    }
    
    return cleaned;
  };

  const sanitizeTID = (tid: string) => {
    // Remove all non-alphanumeric characters and convert to lowercase
    return tid.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!academyId) return;
    if (!formData.courseName) {
      setError('Please select a course.');
      return;
    }

    setIsSubmitting(true);
    setError('');

    try {
      const sanitizedWhatsApp = sanitizeWhatsApp(formData.whatsappNumber);
      const sanitizedTID = sanitizeTID(formData.transactionId);

      const payload = {
        academyId,
        name: formData.name.trim(),
        email: formData.email.trim(),
        whatsappNumber: sanitizedWhatsApp,
        courseName: formData.courseName,
        feeAmount: Number(formData.feeAmount),
        transactionId: sanitizedTID
      };

      const response = await fetch('https://academysoos-knwnig6h.b4a.run/api/student/apply', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Failed to submit application');
      }
      
      setSuccess(true);
      setFormData({
        name: '',
        email: '',
        whatsappNumber: '',
        courseName: '',
        feeAmount: '',
        transactionId: ''
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      console.error("Submission error:", err);
      const errorMessage = err.message || 'Failed to submit. Please check your internet and try again.';
      setError(errorMessage);
      alert(errorMessage);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
          <p className="text-slate-600 font-medium">Loading Application Form...</p>
        </div>
      </div>
    );
  }

  if (error && !academyId) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-2xl shadow-sm border border-slate-200 max-w-md w-full text-center">
          <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-8 h-8" />
          </div>
          <h2 className="text-2xl font-bold text-slate-900 mb-2">Invalid Link</h2>
          <p className="text-slate-600">{error}</p>
        </div>
      </div>
    );
  }

  if (success) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-2xl shadow-sm border border-slate-200 max-w-md w-full text-center">
          <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-4">
            <CheckCircle className="w-8 h-8" />
          </div>
          <h2 className="text-2xl font-bold text-slate-900 mb-2">Application Submitted!</h2>
          <p className="text-slate-600 mb-6">
            Your application has been received successfully. You will be notified once your payment is verified.
          </p>
          <button
            onClick={() => setSuccess(false)}
            className="text-indigo-600 font-medium hover:text-indigo-700 transition-colors"
          >
            Submit another application
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-xl mx-auto">
        <div className="text-center mb-10">
          <h1 className="text-3xl font-bold text-slate-900 mb-2">{academyName}</h1>
          <p className="text-slate-600">Admission Application Form</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-6 sm:p-8">
            {error && (
              <div className="mb-6 p-4 bg-red-50 border border-red-100 rounded-xl flex items-start gap-3 text-red-700">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <p className="text-sm">{error}</p>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-6">
              <div>
                <label htmlFor="name" className="block text-sm font-medium text-slate-700 mb-1">
                  Full Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  id="name"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 transition-all outline-none"
                  placeholder="Enter your full name"
                />
              </div>

              <div>
                <label htmlFor="email" className="block text-sm font-medium text-slate-700 mb-1">
                  Email Address <span className="text-red-500">*</span>
                </label>
                <input
                  type="email"
                  id="email"
                  required
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 transition-all outline-none"
                  placeholder="you@example.com"
                />
              </div>

              <div>
                <label htmlFor="whatsapp" className="block text-sm font-medium text-slate-700 mb-1">
                  WhatsApp Number <span className="text-red-500">*</span>
                </label>
                <input
                  type="tel"
                  id="whatsapp"
                  required
                  value={formData.whatsappNumber}
                  onChange={(e) => setFormData({ ...formData, whatsappNumber: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 transition-all outline-none"
                  placeholder="03XXXXXXXXX or +923XXXXXXXXX"
                />
                <p className="text-xs text-slate-500 mt-1">We will automatically format this to standard E.164 format.</p>
              </div>

              <div>
                <label htmlFor="course" className="block text-sm font-medium text-slate-700 mb-1">
                  Select Course <span className="text-red-500">*</span>
                </label>
                <select
                  id="course"
                  required
                  value={formData.courseName}
                  onChange={(e) => setFormData({ ...formData, courseName: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 transition-all outline-none bg-white"
                >
                  <option value="">-- Select a Course --</option>
                  {courses.map((course) => (
                    <option key={course.id} value={course.courseName}>
                      {course.courseName} {course.timeSlot ? `(${course.timeSlot})` : ''}
                    </option>
                  ))}
                </select>
                {courses.length === 0 && (
                  <p className="text-xs text-amber-600 mt-1">No active courses found. Please contact administration.</p>
                )}
              </div>

              <div>
                <label htmlFor="fee" className="block text-sm font-medium text-slate-700 mb-1">
                  Fee Paid Amount (Rs) <span className="text-red-500">*</span>
                </label>
                <input
                  type="number"
                  id="fee"
                  required
                  min="0"
                  value={formData.feeAmount}
                  onChange={(e) => setFormData({ ...formData, feeAmount: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 transition-all outline-none"
                  placeholder="e.g., 5000"
                />
              </div>

              <div>
                <label htmlFor="tid" className="block text-sm font-medium text-slate-700 mb-1">
                  Transaction ID / TID <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  id="tid"
                  required
                  value={formData.transactionId}
                  onChange={(e) => setFormData({ ...formData, transactionId: e.target.value })}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 transition-all outline-none font-mono"
                  placeholder="Enter Bank/Easypaisa/JazzCash TID"
                />
                <p className="text-xs text-slate-500 mt-1">Spaces and hyphens will be removed automatically.</p>
              </div>

              <button
                type="submit"
                disabled={isSubmitting || courses.length === 0}
                className="w-full bg-indigo-600 text-white py-3.5 px-4 rounded-xl font-semibold hover:bg-indigo-700 focus:ring-4 focus:ring-indigo-200 transition-all disabled:opacity-70 disabled:cursor-not-allowed flex items-center justify-center gap-2 mt-8"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    Submitting...
                  </>
                ) : (
                  <>
                    <Send className="w-5 h-5" />
                    Submit Application
                  </>
                )}
              </button>
            </form>
          </div>
          <div className="bg-slate-50 p-4 border-t border-slate-100 text-center">
            <p className="text-xs text-slate-500">
              Your data is secure and will only be used for admission purposes.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
