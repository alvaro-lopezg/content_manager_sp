import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';

// Firebase web configuration. Not a secret: every browser that loads the app receives it.
// Access control is enforced by Firebase Authentication + Firestore Security Rules.
const firebaseConfig = Object.freeze({
  apiKey: 'AIzaSyANvz5NFcNC7sdmGBFcJ2dKJIScT7AWxrQ',
  authDomain: 'soul-in-pill-cm.firebaseapp.com',
  projectId: 'soul-in-pill-cm',
  storageBucket: 'soul-in-pill-cm.firebasestorage.app',
  messagingSenderId: '703358621468',
  appId: '1:703358621468:web:4c3022b553e4d6c7ed4cd9',
});

export const firebaseApp = initializeApp(firebaseConfig);
