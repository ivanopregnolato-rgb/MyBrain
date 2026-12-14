// MyBrain: invia i promemoria come notifiche push.
// Gira su GitHub Actions ogni 5 minuti (vedi .github/workflows/promemoria.yml).
//
// Cosa legge da Firestore, per ogni persona (users/{uid}/push):
//   - "state": l'elenco dei prossimi promemoria, solo { k: codice, at: orario }.
//     Il testo delle cose da fare NON c'è: resta cifrato e lo conosce solo il dispositivo.
//   - "sub-<dispositivo>": l'indirizzo push di ogni dispositivo con le notifiche attive.
// Il telefono riceve solo il codice e l'orario, e mostra il testo che ha salvato in locale.
import admin from 'firebase-admin';
import webpush from 'web-push';

const SA = process.env.FIREBASE_SERVICE_ACCOUNT;
const PRIV = process.env.VAPID_PRIVATE_KEY;
const PUB = process.env.VAPID_PUBLIC_KEY;
const SUBJECT = process.env.VAPID_SUBJECT || 'https://ivanopregnolato-rgb.github.io/MyBrain/';
if (!SA || !PRIV || !PUB) {
  console.log('Segreti FIREBASE_SERVICE_ACCOUNT o VAPID_PRIVATE_KEY non impostati: niente da fare.');
  process.exit(0);
}

const AHEAD = 4 * 60e3;   // il controllo gira ogni 5 minuti: meglio qualche minuto prima che dopo
const STALE = 60 * 60e3;  // promemoria più vecchi di un'ora: non si mandano più
const now = Date.now();

admin.initializeApp({ credential: admin.credential.cert(JSON.parse(SA)) });
webpush.setVapidDetails(SUBJECT, PUB, PRIV);
const db = admin.firestore();

const snap = await db.collectionGroup('push').get();
const users = new Map();
for (const d of snap.docs) {
  const uid = d.ref.parent.parent && d.ref.parent.parent.id;
  if (!uid) continue;
  const u = users.get(uid) || { state: null, subs: [] };
  if (d.id === 'state') u.state = d;
  else if (d.id.startsWith('sub-') && d.data().sub) u.subs.push(d);
  users.set(uid, u);
}

let sentTot = 0;
for (const [uid, u] of users) {
  if (!u.state || !u.subs.length) continue;
  const st = u.state.data();
  const sent = new Set((st.sent || []).map(s => s.k));
  const due = (st.times || []).filter(t => t && typeof t.k === 'string' && typeof t.at === 'number'
    && t.at <= now + AHEAD && t.at >= now - STALE && !sent.has(t.k));
  if (!due.length) continue;

  const payload = JSON.stringify({ items: due.map(t => ({ k: t.k, at: t.at })) });
  let ok = 0;
  for (const s of u.subs) {
    try {
      await webpush.sendNotification(s.data().sub, payload, { TTL: 3600, urgency: 'high' });
      ok++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) {
        console.log(`Dispositivo non più valido, lo tolgo (${uid.slice(0, 4)}…)`);
        await s.ref.delete().catch(() => {});
      } else console.log(`Invio non riuscito (${e.statusCode || e.message})`);
    }
  }
  // segna come inviati (anche se un dispositivo ha fallito, per non insistere ogni 5 minuti)
  const keep = (st.sent || []).filter(s => s.at >= now - 2 * 86400e3);
  await u.state.ref.set({ sent: [...keep, ...due.map(t => ({ k: t.k, at: t.at }))], lastRun: now }, { merge: true });
  sentTot += due.length;
  console.log(`${due.length} promemoria → ${ok} dispositivi`);
}
console.log(`Fatto: ${sentTot} promemoria inviati.`);
