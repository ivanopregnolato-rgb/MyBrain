// Configurazione di Firebase per MyBrain (progetto mybrain-ae92e).
// Questi valori non sono segreti: identificano solo il progetto.
// I dati sono protetti dalle regole di sicurezza (file firestore.rules).
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyDQAB4syeVReL4KXNE8N46fpidvVZNc9jw",
  authDomain: "mybrain-ae92e.firebaseapp.com",
  projectId: "mybrain-ae92e",
  storageBucket: "mybrain-ae92e.firebasestorage.app",
  messagingSenderId: "403104314727",
  appId: "1:403104314727:web:acb5c45cfa7a866481abc2"
};

// Chiave pubblica per le notifiche push (la parte privata è solo nei segreti di GitHub).
window.VAPID_PUBLIC_KEY = "BMGmM7O0FR7VKpVSiufVS78sm2keFHTq9qdXnZ1NVQma30OfHj79lkvbUizjMQNkaiJlS8JgZOFaJwrwVpdxNgg";

// Indirizzo del ponte AI gratuito (Cloudflare Worker, vedi la cartella ai-ponte).
// Non è un segreto: senza un accesso Google valido il ponte non risponde.
window.AI_URL = "";
