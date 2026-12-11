// MyBrain: funziona anche senza connessione.
// Quando cambi i file dell'app, aumenta il numero qui sotto.
const CACHE = 'mybrain-v8';
const CORE = [
  './', 'index.html', 'manifest.webmanifest', 'firebase-config.js',
  'firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-firestore-compat.js', 'firebase-app-check-compat.js',
  'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('mybrain-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const fromCache = req => caches.open(CACHE).then(c => c.match(req, { ignoreSearch: true }));
const keep = (req, res) => {
  if (res && (res.ok || res.type === 'opaque')) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
  return res;
};

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === self.location.origin;
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (same && url.pathname.includes('/__/')) return; // pagine di accesso di Firebase
  if (!same && !fonts) return; // Firebase gestisce da sé i dati e l'accesso

  if (req.mode === 'navigate') {
    // pagina: prima la rete (così arrivano gli aggiornamenti), senza rete la copia salvata
    e.respondWith(fetch(req).then(r => keep(new Request('index.html'), r))
      .catch(() => fromCache('index.html').then(r => r || fromCache('./'))));
    return;
  }
  // il resto: subito dalla copia salvata, e intanto la aggiorna
  e.respondWith(fromCache(req).then(hit => {
    const net = fetch(req).then(r => keep(req, r)).catch(() => hit);
    return hit || net;
  }));
});
