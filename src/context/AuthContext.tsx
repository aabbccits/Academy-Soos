import React, { createContext, useContext, useEffect, useState } from 'react';
import { 
  createUserWithEmailAndPassword, 
  signInWithEmailAndPassword, 
  signInWithPopup, 
  GoogleAuthProvider, 
  signOut, 
  onAuthStateChanged,
  User
} from 'firebase/auth';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../services/firebase';

const AuthContext = createContext<any>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  async function register(email: string, password: string, academyName: string) {
    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
    await setDoc(doc(db, 'Academies', userCredential.user.uid), {
      academyName,
      email,
      createdAt: serverTimestamp()
    });
  }

  async function login(email: string, password: string) {
    return await signInWithEmailAndPassword(auth, email, password);
  }

  async function loginWithGoogle() {
    const userCredential = await signInWithPopup(auth, new GoogleAuthProvider());
    // اکیڈمی کا ریکارڈ چیک کرنا یا بنانا
    await setDoc(doc(db, 'Academies', userCredential.user.uid), {
      academyName: userCredential.user.displayName || 'My Academy',
      email: userCredential.user.email,
      updatedAt: serverTimestamp()
    }, { merge: true });
    return userCredential;
  }

  async function logout() {
    return await signOut(auth);
  }

  return (
    <AuthContext.Provider value={{ currentUser, loading, login, register, loginWithGoogle, logout }}>
      {!loading && children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
