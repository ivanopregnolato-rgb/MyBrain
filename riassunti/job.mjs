// MyBrain: riassunto automatico della giornata.
//
// Lo usa un'attività programmata di Claude Code (vedi riassunti/ISTRUZIONI.md):
// è Claude stesso, con il piano dell'utente, a scrivere i riassunti. Questo script
// fa solo la parte meccanica: legge da Firestore, decifra, cifra, riscrive.
//
//   node riassunti/job.mjs prova     controlla segreti, accesso e chiave
//   node riassunti/job.mjs prepara   scrive in /tmp/mybrain-riassunti/ le giornate da riassumere
//        (con --solo-attivita: solo le attività cambiate, per il giro di ogni ora)
//   node riassunti/job.mjs salva     cifra i riassunti scritti e li salva nell'account
//
// Cosa c'è in Firestore, per ogni persona (users/{uid}/ai):
//   config      { jobPub, userPub }: chiavi pubbliche (P-256). La privata del job è
//               solo nel segreto MYBRAIN_RIASSUNTO_KEY; quella della persona è nel
//               documento "key", cifrata con la sua frase segreta.
//   in-AAAA-MM-GG   testo della giornata, cifrato per il job (jobPub)
//   out-AAAA-MM-GG  riassunto, cifrato per la persona (userPub): solo l'app lo legge
//   in-act-<id> / out-act-<id>  lo stesso per ogni attività (stato complessivo)
//
// Segreti (variabili dell'ambiente cloud dedicato, mai nel codice):
//   MYBRAIN_FIREBASE_SA     chiave JSON dell'account di servizio (ruolo "Cloud Datastore User"), anche in base64
//   MYBRAIN_RIASSUNTO_KEY   chiave privata del job, creata dall'app ("mybrain-job-1:…")
// Nessuna dipendenza: solo Node 20+ (fetch e WebCrypto).
import { createSign } from 'node:crypto';
import { mkdir, readFile, writeFile, rm, readdir } from 'node:fs/promises';
const { subtle } = globalThis.crypto;

const DIR = '/tmp/mybrain-riassunti';
const KEEP_DAYS = 14;      // testi delle giornate più vecchi di così: cancellati
const LOOKBACK_DAYS = 7;   // si riassumono solo le giornate degli ultimi 7 giorni
const te = new TextEncoder(), td = new TextDecoder();
const b64 = u => Buffer.from(u).toString('base64');
const unb64 = s => new Uint8Array(Buffer.from(s, 'base64'));
const EC = { name: 'ECDH', namedCurve: 'P-256' };
const die = m => { console.error(m); process.exit(1); };

/* ---------- cifratura: ECDH P-256 + HKDF-SHA256 + AES-GCM (identica a index.html) ---------- */
async function hkdf(shared, epk, rpk, info) {
  const base = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const salt = new Uint8Array(epk.length + rpk.length); salt.set(epk); salt.set(rpk, epk.length);
  return subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: te.encode('mybrain-riassunto-v1|' + info) },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(pubB64, obj, aad) {
  const rpk = unb64(pubB64), rk = await subtle.importKey('raw', rpk, EC, false, []);
  const e = await subtle.generateKey(EC, true, ['deriveBits']);
  const epk = new Uint8Array(await subtle.exportKey('raw', e.publicKey));
  const key = await hkdf(await subtle.deriveBits({ name: 'ECDH', public: rk }, e.privateKey, 256), epk, rpk, aad);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, key, te.encode(JSON.stringify(obj)));
  return { v: 1, epk: b64(epk), iv: b64(iv), ct: b64(ct) };
}
async function open(priv, pubB64, d, aad) {
  const epk = unb64(d.epk), ek = await subtle.importKey('raw', epk, EC, false, []);
  const key = await hkdf(await subtle.deriveBits({ name: 'ECDH', public: ek }, priv, 256), epk, unb64(pubB64), aad);
  const pt = await subtle.decrypt({ name: 'AES-GCM', iv: unb64(d.iv), additionalData: te.encode(aad) }, key, unb64(d.ct));
  return JSON.parse(td.decode(pt));
}
async function jobKey() {
  const s = (process.env.MYBRAIN_RIASSUNTO_KEY || '').trim();
  if (!s) die('Manca il segreto MYBRAIN_RIASSUNTO_KEY: crealo dall\'app (Account e dati → Riassunto automatico).');
  if (!s.startsWith('mybrain-job-1:')) die('MYBRAIN_RIASSUNTO_KEY non ha il formato giusto (deve iniziare con "mybrain-job-1:").');
  const k = await subtle.importKey('pkcs8', unb64(s.slice(14)), EC, true, ['deriveBits']);
  const j = await subtle.exportKey('jwk', k);
  const raw = new Uint8Array(65); raw[0] = 4; raw.set(Buffer.from(j.x, 'base64url'), 1); raw.set(Buffer.from(j.y, 'base64url'), 33);
  return { priv: await subtle.importKey('pkcs8', unb64(s.slice(14)), EC, false, ['deriveBits']), pub: b64(raw) };
}

/* ---------- Firestore via REST, con l'account di servizio ---------- */
let SA, TOKEN, BASE;
async function auth() {
  // accetta il JSON così com'è o in base64 (come lo prepara l'app)
  const raw = (process.env.MYBRAIN_FIREBASE_SA || '').trim();
  try { SA = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8')); } catch { die('Manca o non è valido il segreto MYBRAIN_FIREBASE_SA (JSON dell\'account di servizio).'); }
  const now = Math.floor(Date.now() / 1000), enc = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = enc({ alg: 'RS256', typ: 'JWT' }) + '.' + enc({ iss: SA.client_email, scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
  const sig = createSign('RSA-SHA256').update(body).sign(SA.private_key).toString('base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: body + '.' + sig }) });
  if (!r.ok) die(`Accesso a Google non riuscito (${r.status}): controlla MYBRAIN_FIREBASE_SA.`);
  TOKEN = (await r.json()).access_token;
  BASE = `https://firestore.googleapis.com/v1/projects/${SA.project_id}/databases/(default)/documents`;
}
async function fs(method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) { const t = await r.text(); throw new Error(`Firestore ${method} ${r.status}: ${t.slice(0, 200)}`); }
  return r.status === 204 ? null : r.json();
}
const fromV = v => 'stringValue' in v ? v.stringValue : 'integerValue' in v ? Number(v.integerValue) : 'doubleValue' in v ? v.doubleValue
  : 'booleanValue' in v ? v.booleanValue : 'nullValue' in v ? null : undefined;
const toV = x => typeof x === 'string' ? { stringValue: x } : Number.isInteger(x) ? { integerValue: String(x) } : typeof x === 'number' ? { doubleValue: x }
  : typeof x === 'boolean' ? { booleanValue: x } : { nullValue: null };
const fields = d => Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, fromV(v)]));

// tutti i documenti users/{uid}/ai/*, raggruppati per persona
async function load() {
  const res = await fs('POST', ':runQuery', { structuredQuery: { from: [{ collectionId: 'ai', allDescendants: true }] } });
  const users = new Map();
  for (const x of res) {
    if (!x.document) continue;
    const m = x.document.name.match(/\/documents\/users\/([^/]+)\/ai\/([^/]+)$/);
    if (!m) continue;
    const u = users.get(m[1]) || { uid: m[1], docs: {} };
    u.docs[m[2]] = fields(x.document); users.set(m[1], u);
  }
  return [...users.values()];
}
const daysAgo = n => { const d = new Date(Date.now() - n * 864e5); return d.toISOString().slice(0, 10); };

/* ---------- comandi ---------- */
const cmd = process.argv[2], onlyActs = process.argv.includes('--solo-attivita');
if (!['prova', 'prepara', 'salva'].includes(cmd)) die('Uso: node riassunti/job.mjs prova | prepara | salva');
const key = await jobKey();
await auth();
const users = await load();
const mine = users.filter(u => u.docs.config && u.docs.config.jobPub === key.pub);

if (cmd === 'prova') {
  console.log(`Accesso a Firestore: ok (progetto ${SA.project_id}).`);
  console.log(`Persone con il riassunto attivo: ${users.filter(u => u.docs.config).length}; con questa chiave: ${mine.length}.`);
  if (!mine.length) console.log('La chiave non corrisponde a nessun account: ricreala dall\'app e aggiorna MYBRAIN_RIASSUNTO_KEY.');
  process.exit(0);
}

if (cmd === 'prepara') {
  await rm(DIR, { recursive: true, force: true }); await mkdir(DIR, { recursive: true, mode: 0o700 });
  const todo = [], map = [];
  for (const u of mine) {
    for (const [id, d] of Object.entries(u.docs)) {
      if (!id.startsWith('in-')) continue;
      const day = id.slice(3), isAct = day.startsWith('act-');
      if (!isAct && (onlyActs || day < daysAgo(LOOKBACK_DAYS))) continue;
      const out = u.docs['out-' + day];
      if (out && out.src >= d.updated) continue; // già riassunta, nessuna novità
      let txt, name, closed;
      try { const v = await open(key.priv, key.pub, d, `in:${u.uid}:${day}`); txt = v.text; name = v.name; closed = !!v.closed; }
      catch { console.log(`Giornata ${day}: non riesco a decifrarla, la salto.`); continue; }
      if (!txt || !txt.trim()) continue;
      const n = todo.length + 1;
      todo.push(isAct ? { n, tipo: 'attività', attivita: String(name || ''), completata: closed, testo: txt } : { n, tipo: 'giornata', giorno: day, testo: txt });
      map.push({ n, uid: u.uid, day, src: d.updated, closed: !!closed, userPub: u.docs.config.userPub });
    }
  }
  await writeFile(`${DIR}/giornate.json`, JSON.stringify(todo, null, 2), { mode: 0o600 });
  await writeFile(`${DIR}/.mappa.json`, JSON.stringify(map), { mode: 0o600 });
  if (!todo.length) { console.log('Niente da riassumere: nessuna giornata nuova o cambiata.'); await rm(DIR, { recursive: true, force: true }); }
  else console.log(`Da riassumere: ${todo.filter(x => x.tipo === 'giornata').length} giornate e ${todo.filter(x => x.tipo === 'attività').length} attività, in ${DIR}/giornate.json.\nPer ognuna scrivi il riassunto in ${DIR}/<n>.md, poi esegui: node riassunti/job.mjs salva`);
  process.exit(0);
}

if (cmd === 'salva') {
  let map;
  try { map = JSON.parse(await readFile(`${DIR}/.mappa.json`, 'utf8')); } catch { die('Niente da salvare: esegui prima "prepara".'); }
  const have = new Set(await readdir(DIR));
  let ok = 0;
  for (const m of map) {
    if (!have.has(`${m.n}.md`)) { console.log(`Elemento ${m.n}: manca ${m.n}.md, la salto.`); continue; }
    const text = (await readFile(`${DIR}/${m.n}.md`, 'utf8')).trim().slice(0, 6000);
    if (!text) continue;
    const at = Date.now();
    const sealed = await seal(m.userPub, { day: m.day, text, at, closed: m.closed }, `out:${m.uid}:${m.day}`);
    const doc = { ...sealed, src: m.src, at };
    await fs('PATCH', `/users/${m.uid}/ai/out-${m.day}`, { fields: Object.fromEntries(Object.entries(doc).map(([k, v]) => [k, toV(v)])) });
    ok++;
  }
  // pulizia: testi delle giornate vecchie (in-) e riassunti molto vecchi non servono più al job
  for (const u of mine) for (const id of Object.keys(u.docs))
    if (id.startsWith('in-') && !id.startsWith('in-act-') && id.slice(3) < daysAgo(KEEP_DAYS)) await fs('DELETE', `/users/${u.uid}/ai/${id}`).catch(e => console.log(e.message));
  await rm(DIR, { recursive: true, force: true });
  console.log(`Salvati ${ok} riassunti, cifrati: solo l'app con la frase segreta può leggerli.`);
  process.exit(0);
}
