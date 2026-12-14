# Attivare il riassunto AI (gratis)

Il riassunto usa **Groq**, un servizio AI con un piano gratuito (circa 100 riassunti al giorno, più che sufficienti).
Groq non conserva i testi che riceve.
Tra l'app e Groq c'è un piccolo **ponte** su **Cloudflare**, anche questo gratis. Il ponte custodisce la chiave di Groq, così la chiave non finisce mai nell'app, e risponde solo a te dopo aver controllato il tuo accesso Google.

Ci vogliono circa 10-15 minuti, e si fa una volta sola: poi il riassunto funziona su tutti i tuoi dispositivi.

## 1. Prendi la chiave gratuita di Groq
1. Vai su https://console.groq.com e accedi (anche con Google).
2. Apri **API Keys**, poi **Create API Key**. Come nome scrivi `MyBrain`.
3. Copia la chiave, che inizia con `gsk_`, e tienila a portata di mano: si vede una volta sola.

## 2. Crea il ponte su Cloudflare
1. Vai su https://dash.cloudflare.com e crea un account gratuito (o accedi).
2. Nel menu a sinistra apri **Compute (Workers)**, poi **Workers & Pages**, poi **Create** e scegli **Start with Hello World!**.
3. Come nome scrivi `mybrain-ai` e premi **Deploy**.
4. Premi **Edit code**. Cancella tutto il codice che vedi e incolla al suo posto il contenuto del file [`worker.js`](worker.js) di questa cartella. Premi **Deploy**.
5. Torna alla pagina del Worker e apri **Settings**, poi **Variables and Secrets**, poi **Add**:
   - Type **Secret**, nome `GROQ_API_KEY`, valore: la chiave `gsk_…` del punto 1.
   - Type **Text**, nome `ALLOWED_EMAILS`, valore: la tua email Google con cui entri in MyBrain.
   - Premi **Deploy** per salvare.
6. In alto trovi l'indirizzo del ponte, tipo `https://mybrain-ai.tuonome.workers.dev`. Copialo.

## 3. Collega l'app al ponte
Manda l'indirizzo del punto 2.6 a Claude nel thread: lo inserisco io nel file `firebase-config.js` (riga `window.AI_URL`).
In alternativa puoi farlo tu da GitHub, modificando quella riga così:

```js
window.AI_URL = "https://mybrain-ai.tuonome.workers.dev";
```

## Come si usa
Nel **Diario** tocca **Riassunto AI**. La prima volta l'app ti spiega cosa invia e ti chiede il permesso.
Il testo parte solo quando tocchi il pulsante, e si invia solo la giornata che stai guardando. Il resto resta cifrato.
