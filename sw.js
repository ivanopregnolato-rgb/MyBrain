// MyBrain: funziona anche senza connessione.
// La versione sta in version.js: quando cambi i file dell'app, aumenta il numero lì.
importScripts('version.js');
const CACHE = 'mybrain-v' + self.MYBRAIN_VERSION;
const CORE = [
  './', 'index.html', 'version.js', 'manifest.webmanifest', 'firebase-config.js',
  'firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-firestore-compat.js', 'firebase-app-check-compat.js',
  'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('mybrain-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const fromCache = req => caches.open(CACHE).then(c => c.match(req, { ignoreSearch: true }));
// dalla rete saltando la cache del browser (GitHub Pages la tiene 10 minuti)
const fresh = req => fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
  .then(r => r.redirected ? fetch(req) : r);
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
    e.respondWith(fresh(req).then(r => keep(new Request('index.html'), r))
      .catch(() => fromCache('index.html').then(r => r || fromCache('./'))));
    return;
  }
  if (same && url.pathname.endsWith('/version.js')) {
    // il numero di versione: sempre quello pubblicato, la copia salvata solo senza rete
    e.respondWith(fresh(req).then(r => keep(new Request('version.js'), r))
      .catch(() => fromCache('version.js')));
    return;
  }
  // il resto: subito dalla copia salvata, e intanto la aggiorna
  e.respondWith(fromCache(req).then(hit => {
    const net = fetch(req).then(r => keep(req, r)).catch(() => hit);
    return hit || net;
  }));
});

// Notifiche push: dal server arrivano solo codice e orario del promemoria;
// il testo lo prendo da quello che l'app ha salvato su questo dispositivo.
const textsFor = keys => new Promise(ok => {
  const out = {};
  let r; try { r = indexedDB.open('mybrain-notifiche', 1); } catch (e) { ok(out); return; }
  r.onupgradeneeded = () => r.result.createObjectStore('n');
  r.onerror = () => ok(out);
  r.onsuccess = () => {
    const db = r.result;
    try {
      const st = db.transaction('n', 'readonly').objectStore('n');
      let left = keys.length; if (!left) { db.close(); ok(out); return; }
      for (const k of keys) {
        const g = st.get(k);
        g.onsuccess = () => { if (g.result) out[k] = g.result; if (!--left) { db.close(); ok(out); } };
        g.onerror = () => { if (!--left) { db.close(); ok(out); } };
      }
    } catch (e) { db.close(); ok(out); }
  };
});
const hm = at => new Date(at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (_) {}
  const items = (d.items || []).filter(i => i && typeof i.k === 'string');
  e.waitUntil(textsFor(items.map(i => i.k)).then(tx => {
    const opt = { icon: 'icon-192.png', badge: 'icon-192.png' };
    if (!items.length) return self.registration.showNotification('MyBrain', { ...opt, body: 'Hai un promemoria.', data: { url: './' } });
    return Promise.all(items.map(i => {
      const t = tx[i.k], day = i.k.startsWith('g:');
      return self.registration.showNotification(
        t ? t.title : day ? 'Le cose da fare di oggi' : 'Promemoria di MyBrain',
        { ...opt, tag: i.k,
          body: t ? t.body : day ? 'Apri MyBrain per vederle.' : 'Hai una cosa da fare alle ' + hm(i.at) + '.',
          data: { url: (t && t.url) || (day ? './#diario' : './#da-fare') } });
    }));
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if (c.url.startsWith(self.registration.scope)) return c.focus().then(w => (w || c).navigate ? (w || c).navigate(url).catch(() => w) : w);
    return self.clients.openWindow(url);
  }));
});
