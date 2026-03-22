import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { collection, getDocs, addDoc, serverTimestamp, query, orderBy, doc, getDoc } from 'firebase/firestore';
import { db } from '../services/firebase';
import { Course } from '../database';
import { CheckCircle, AlertCircle, Loader2, Send } from 'lucide-react';

export default function ApplyForm() {
  const { academyId } = useParams<{ academyId: string }>();
  const [academyName, setAcademyName] = useState('Academy');
  const [courses, setCourses] = useState<Course[]>([]);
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
        setError('Invalid Academy Link. Please ask your teacher for the correct link.');
        setLoading(false);
        return;
      }

      try {
        // 1. Fetch Academy Name
        const academyRef = doc(db, 'Academies', academyId);
        const academySnap = await getDoc(academyRef);
        if (academySnap.exists()) {
          setAcademyName(academySnap.data().academyName || 'Academy');
        }

        // 2. Fetch Courses
        const coursesRef = collection(db, 'Academies', academyId, 'Active_Courses');
        try {
          const q = query(coursesRef, orderBy('createdAt', 'desc'));
          const snapshot = await getDocs(q);
          const coursesList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() as object } as Course));
          setCourses(coursesList);
        } catch (indexErr: any) {
          // Fallback if index is missing
          const snapshot = await getDocs(coursesRef);
          const coursesList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() as object } as Course));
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
      const studentData = {
        fullName: formData.name.trim(),
        email: formData.email.trim(),
        whatsappNumber: formData.whatsappNumber.trim(),
        courseName: formData.courseName,
        feeAmount: Number(formData.feeAmount),
        transactionId: formData.transactionId.trim().toLowerCase().replace(/[\s-]/g, ''),
        status: 'Pending',
        appliedAt: serverTimestamp()
      };

      await addDoc(collection(db, 'Academies', academyId, 'Pending_Students'), studentData);
      setSuccess(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      console.error("Submission error:", err);
      setError('Failed to submit. Please check your internet and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-4">
        <Loader2 className="w-10 h-10 text-indigo-600 animate-spin mb-4" />
        <p className="text-slate-600 font-medium">Loading Admission Form...</p>
      </div>
    );
  }

  if (error && courses.length === 0 && !success) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
        <div className="max-w-md w-full bg-white p-8 rounded-2xl shadow-sm border border-slate-200 text-center">
          <AlertCircle className="w-16 h-16 text-rose-500 mx-auto mb-4" />
          <h2 className="text-xl font-bold text-slate-900 mb-2">Oops! Something went wrong</h2>
          <p className="text-slate-600 mb-6">{error}</p>
          <button 
            onClick={() => window.location.reload()}
            className="w-full bg-indigo-600 text-white py-3 rounded-xl font-semibold hover:bg-indigo-700 transition-colors"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 py-12 px-4 sm:px-6">
      <div className="max-w-xl mx-auto">
        {/* Header Section */}
        <div className="bg-white rounded-t-2xl border-t-8 border-indigo-600 shadow-sm p-8 mb-4 border-x border-b border-slate-200">
          <h1 className="text-3xl font-bold text-slate-900 mb-2">{academyName}</h1>
          <p className="text-slate-600">Admission & Registration Form</p>
          <div className="mt-4 pt-4 border-t border-slate-100 flex items-center gap-2 text-sm text-slate-500">
            <span className="text-rose-500 font-bold">*</span> Indicates required field
          </div>
        </div>

        {success ? (
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-10 text-center animate-in fade-in zoom-in duration-300">
            <div className="w-20 h-20 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-6">
              <CheckCircle className="w-10 h-10 text-emerald-600" />
            </div>
            <h2 className="text-2xl font-bold text-slate-900 mb-3">Application Submitted!</h2>
            <p className="text-slate-600 mb-8 leading-relaxed">
              Thank you for applying to <strong>{academyName}</strong>. Your application is now pending review. 
              We will contact you on WhatsApp once your payment is verified.
            </p>
            <button 
              onClick={() => setSuccess(false)}
              className="text-indigo-600 font-semibold hover:underline"
            >
              Submit another response
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Personal Info Section */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-8">
              <div className="space-y-6">
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Full Name <span className="text-rose-500">*</span>
                  </label>
                  <input 
                    type="text" 
                    required
                    value={formData.name}
                    onChange={e => setFormData({...formData, name: e.target.value})}
                    placeholder="Enter your full name"
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                  />
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    WhatsApp Number <span className="text-rose-500">*</span>
                  </label>
                  <input 
                    type="tel" 
                    required
                    value={formData.whatsappNumber}
                    onChange={e => setFormData({...formData, whatsappNumber: e.target.value})}
                    placeholder="e.g. 03001234567"
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                  />
                  <p className="text-xs text-slate-400 mt-2 italic">Format: 03XXXXXXXXX</p>
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Email Address <span className="text-slate-400 font-normal">(Optional)</span>
                  </label>
                  <input 
                    type="email" 
                    value={formData.email}
                    onChange={e => setFormData({...formData, email: e.target.value})}
                    placeholder="your@email.com"
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                  />
                </div>
              </div>
            </div>

            {/* Course & Payment Section */}
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-8">
              <div className="space-y-6">
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Select Course <span className="text-rose-500">*</span>
                  </label>
                  <select 
                    required
                    value={formData.courseName}
                    onChange={e => setFormData({...formData, courseName: e.target.value})}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition-all appearance-none"
                  >
                    <option value="">Choose a course...</option>
                    {courses.map(c => (
                      <option key={c.id} value={c.courseName}>{c.courseName}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Fee Paid Amount (Rs.) <span className="text-rose-500">*</span>
                  </label>
                  <input 
                    type="number" 
                    required
                    min="0"
                    value={formData.feeAmount}
                    onChange={e => setFormData({...formData, feeAmount: e.target.value})}
                    placeholder="e.g. 5000"
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                  />
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">
                    Transaction ID (TID) <span className="text-rose-500">*</span>
                  </label>
                  <input 
                    type="text" 
                    required
                    value={formData.transactionId}
                    onChange={e => setFormData({...formData, transactionId: e.target.value})}
                    placeholder="Enter the TID from your bank SMS"
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition-all font-mono"
                  />
                  <p className="text-xs text-slate-400 mt-2 italic">Please double check your TID before submitting.</p>
                </div>
              </div>
            </div>

            {error && (
              <div className="bg-rose-50 border border-rose-200 text-rose-600 p-4 rounded-xl flex items-center gap-3">
                <AlertCircle className="w-5 h-5 flex-shrink-0" />
                <p className="text-sm font-medium">{error}</p>
              </div>
            )}

            <div className="flex items-center justify-between pt-4">
              <button 
                type="button"
                onClick={() => setFormData({ name: '', email: '', whatsappNumber: '', courseName: '', feeAmount: '', transactionId: '' })}
                className="text-slate-500 font-medium hover:text-slate-700 transition-colors"
              >
                Clear form
              </button>
              <button 
                type="submit"
                disabled={isSubmitting}
                className="bg-indigo-600 text-white px-8 py-3 rounded-xl font-bold hover:bg-indigo-700 transition-all shadow-md flex items-center gap-2 disabled:opacity-50"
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
            </div>
          </form>
        )}

        <footer className="mt-12 text-center text-slate-400 text-xs">
          <p>This form was created by {academyName} Management System.</p>
          <p className="mt-1">Never submit passwords through this form.</p>
        </footer>
      </div>
    </div>
  );
}
