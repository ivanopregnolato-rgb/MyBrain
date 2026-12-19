# Attivare il riassunto automatico della giornata

Ogni sera un'**attività programmata di Claude**, con il tuo piano Claude (nessun costo in più, nessuna chiave API), legge la giornata da MyBrain e scrive un breve riassunto che trovi nel **Diario**, sotto "Fatto finora".

## Come restano protetti i dati

- Quando il riassunto è attivo, l'app manda nel tuo account una copia del testo della giornata **cifrata con la chiave del riassunto**. La chiave privata per aprirla esiste solo nell'ambiente cloud del progetto, dove gira l'attività programmata.
- Il riassunto torna nel tuo account **cifrato con la tua chiave**, che è a sua volta cifrata con la tua frase segreta: lo apre solo MyBrain sui tuoi dispositivi. La frase segreta non lascia mai il dispositivo.
- Claude, durante l'attività, legge il testo in chiaro per poterlo riassumere: il testo compare nella cronologia di quella sessione, nel tuo account Claude, come in qualsiasi chat.
- Il resto dei dati (cose da fare, attività, storico) resta cifrato come sempre. I testi inviati più vecchi di 14 giorni vengono cancellati.
- Puoi spegnere tutto in **Account e dati → Riassunto automatico → Disattiva**: cancella testi e riassunti dal tuo account.

Ci vogliono circa 10 minuti, una volta sola.

## 1. Crea un account di servizio dedicato (Google Cloud)

1. Apri https://console.cloud.google.com/iam-admin/serviceaccounts?project=mybrain-ae92e e accedi con lo stesso account Google di Firebase.
2. **Crea account di servizio**. Nome: `mybrain-riassunti`. Premi **Crea e continua**.
3. In **Ruolo** cerca e scegli **Cloud Datastore User** (solo questo: può leggere e scrivere nel database, nient'altro del progetto). Premi **Continua**, poi **Fine**.
4. Apri l'account appena creato, scheda **Chiavi** → **Aggiungi chiave** → **Crea nuova chiave** → **JSON** → **Crea**. Si scarica un file `.json`: tienilo per il passo 2.

## 2. Attiva il riassunto in MyBrain

1. Apri MyBrain, tocca il tuo account in alto → **Account e dati** → **Riassunto automatico** → **Attiva il riassunto automatico**.
2. Compare un riquadro con la chiave del riassunto. Tocca **Scegli il file JSON dell'account di servizio** e scegli il file del passo 1: viene letto solo sul dispositivo.
3. Tocca **Copia le righe**: hai copiato due righe, `MYBRAIN_RIASSUNTO_KEY=…` e `MYBRAIN_FIREBASE_SA=…`.

Dopo averle incollate al passo 3 puoi cancellare il file JSON dal dispositivo.

## 3. Incolla le righe nell'ambiente cloud del progetto

1. Su claude.ai apri il progetto MyBrain → **Impostazioni del progetto** → **Ambiente cloud**, e apri le impostazioni (icona ingranaggio) dell'ambiente che usa il progetto.
2. In **Variabili d'ambiente** incolla le due righe e salva.

L'attività programmata gira con le impostazioni del progetto, quindi le chiavi vanno nel suo ambiente. Vuol dire che anche le altre sessioni di lavoro del progetto potrebbero leggerle: la chiave del riassunto apre solo le copie delle giornate inviate per il riassunto, non il resto dei dati, che resta cifrato con la frase segreta.

## Fatto

Da quella sera il riassunto compare nel Diario. Per provarlo subito, chiedi a Claude nel thread di avviare il riassunto adesso.

Se cambi dispositivo non serve rifare nulla. Se pensi che la chiave sia finita in mani sbagliate: **Crea una nuova chiave** in MyBrain e sostituisci la riga `MYBRAIN_RIASSUNTO_KEY` nell'ambiente.
