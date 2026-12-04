import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';

// Configuración web de Firebase (proyecto "comprihn"). Es pública por diseño: la protegen los
// "Dominios autorizados" de la consola. Se puede sobrescribir con variables VITE_FIREBASE_* (Vercel / .env).
const env = import.meta.env;
const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || 'AIzaSyBogerA_4g4t8Slt138kCxTDsXheddpEKM',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || 'comprihn.firebaseapp.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'comprihn',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || 'comprihn.firebasestorage.app',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '714687697375',
  appId: env.VITE_FIREBASE_APP_ID || '1:714687697375:web:5fb1fd243267982b41f46a',
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' }); // deja elegir la cuenta de Google
