
/* firebase-config.js */


window.ITSM = window.ITSM || {};

const firebaseConfig = {
  apiKey: "AIzaSyC3L_vum39zQ3lqwFhgViz-4IPiHbopc6k",
  authDomain: "itil-servicedesk-89ba8.firebaseapp.com",
  projectId: "itil-servicedesk-89ba8",
  storageBucket: "itil-servicedesk-89ba8.firebasestorage.app",
  messagingSenderId: "340104931598",
  appId: "1:340104931598:web:22b93523765a063b358f5f",
  measurementId: "G-79HSN2S8DV"
};

if (!firebase.apps.length) 
    firebase.initializeApp(firebaseConfig);

window.ITSM.Firebase = {
    auth: firebase.auth(),
    db: firebase.firestore(),
    storage: firebase.storage()
};

console.log("Firebase conectado correctamente");
