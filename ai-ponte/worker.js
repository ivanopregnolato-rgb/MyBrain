// MyBrain · ponte AI (Cloudflare Worker, piano gratuito).
//
// Cosa fa: riceve dall'app la richiesta di riassunto, controlla che arrivi da te
// (accesso Google di MyBrain) e la passa a Groq, che scrive il riassunto.
// La chiave di Groq sta solo qui, come "segreto" di Cloudflare: non è nel codice dell'app.
// Questo ponte non salva niente: il testo passa e basta.
//
// Impostazioni (Cloudflare → il tuo Worker → Settings → Variables and Secrets):
//   GROQ_API_KEY   (Secret)  la chiave gratuita di console.groq.com
//   ALLOWED_EMAILS (Text)    la tua email Google (più di una: separate da virgola). Solo queste possono usarlo.
const PROJECT = 'mybrain-ae92e';
const ORIGINS = ['https://ivanopregnolato-rgb.github.io'];
const MODEL = 'openai/gpt-oss-120b';
const JWKS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const MAX_INPUT = 20000; // caratteri: una giornata di lavoro ci sta largamente

const cors = origin => ({
  'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0],
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin'
});
const json = (obj, status, origin) => new Response(JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json', ...cors(origin) }
});

const b64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
let keys = null, keysAt = 0;
async function googleKeys() {
  if (!keys || Date.now() - keysAt > 3600e3) {
    const r = await fetch(JWKS, { cf: { cacheTtl: 3600 } });
    keys = (await r.json()).keys; keysAt = Date.now();
  }
  return keys;
}
// Verifica il "biglietto" di accesso di Firebase (ID token, firmato da Google).
async function verify(token) {
  const [h, p, s] = String(token).split('.');
  if (!s) throw new Error('token');
  const head = JSON.parse(new TextDecoder().decode(b64u(h)));
  const pay = JSON.parse(new TextDecoder().decode(b64u(p)));
  if (head.alg !== 'RS256') throw new Error('alg');
  const jwk = (await googleKeys()).find(k => k.kid === head.kid);
  if (!jwk) throw new Error('kid');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(s), new TextEncoder().encode(h + '.' + p));
  const now = Date.now() / 1000;
  if (!ok || pay.aud !== PROJECT || pay.iss !== 'https://securetoken.google.com/' + PROJECT
      || !(pay.exp > now) || !(pay.iat < now + 300) || !pay.sub) throw new Error('token');
  return pay;
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    if (req.method !== 'POST') return json({ error: 'metodo' }, 405, origin);
    if (!ORIGINS.includes(origin)) return json({ error: 'origine' }, 403, origin);
    if (!env.GROQ_API_KEY) return json({ error: 'chiave_mancante' }, 500, origin);

    let user;
    try { user = await verify((req.headers.get('Authorization') || '').replace(/^Bearer /, '')); }
    catch (e) { return json({ error: 'accesso' }, 401, origin); }
    const allowed = String(env.ALLOWED_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    if (!allowed.length) return json({ error: 'email_mancanti' }, 500, origin);
    if (!(user.email_verified && allowed.includes(String(user.email).toLowerCase())))
      return json({ error: 'non_autorizzato' }, 403, origin);

    let body;
    try { body = await req.json(); } catch (e) { return json({ error: 'richiesta' }, 400, origin); }
    const system = String(body.system || '').slice(0, 2000), prompt = String(body.prompt || '');
    if (!prompt || prompt.length > MAX_INPUT) return json({ error: 'richiesta' }, 400, origin);

    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + env.GROQ_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL, max_tokens: 4000, temperature: 0.3, reasoning_effort: 'low',
        messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }]
      })
    });
    if (r.status === 429) return json({ error: 'limite' }, 429, origin);
    if (!r.ok) return json({ error: 'groq', status: r.status }, 502, origin);
    const d = await r.json();
    const text = d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content || '';
    return json({ text: String(text).trim() }, 200, origin);
  }
};
