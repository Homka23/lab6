import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyCWW8YgkUOkdfID6jelv5hUw25DgGZSM1s",
  authDomain: "lab4-8112d.firebaseapp.com",
  projectId: "lab4-8112d",
  storageBucket: "lab4-8112d.firebasestorage.app",
  messagingSenderId: "438536208808",
  appId: "1:438536208808:web:82e1a0e4854f5e9f8e9d9d",
};

const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();

export const auth = getAuth(app);
export const db = getFirestore(app);
