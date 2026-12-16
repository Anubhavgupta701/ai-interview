import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyBpvbu1QRYJ9Wk7weO79PYGx6QLy1Yvzlc",
  authDomain: "tonal-card-3qvh5.firebaseapp.com",
  projectId: "tonal-card-3qvh5",
  storageBucket: "tonal-card-3qvh5.firebasestorage.app",
  messagingSenderId: "302587073664",
  appId: "1:302587073664:web:57fe8f40989632d853c265"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const provider = new GoogleAuthProvider();

export { auth, provider };
