# Brain

Assistente personale intelligente. Il nome dell'assistente, per ora, è **FIM** (Federico, Isabel, Mary).

## Cosa fa la versione 0.1

- Pagina con il cervello a rete neurale di FIM, installabile sulla schermata Home dell'iPhone come app.
- Accesso protetto da un codice personale.
- Pulsante **Parla con FIM**: conversazione a voce con l'agente ElevenLabs (voce di Matteo), con il microfono del dispositivo.
- La chiave di ElevenLabs resta sul server. La pagina riceve solo un indirizzo firmato, valido per una singola conversazione.

## Struttura

```
public/            pagina e immagini (servite così come sono)
  index.html       interfaccia di FIM
  manifest.webmanifest, img/
api/
  sessione.js      verifica il codice di accesso e apre la conversazione ElevenLabs
vercel.json        impostazioni di pubblicazione e intestazioni di sicurezza
```

## Messa online su Vercel

1. Su vercel.com: **Add New → Project**, importa il repository `brain` da GitHub. Framework: **Other**. Non serve nessun comando di build.
2. In **Settings → Environment Variables** aggiungi:
   - `BRAIN_ACCESS_CODE`: il tuo codice di accesso, lungo e difficile da indovinare.
   - `ELEVENLABS_API_KEY`: chiave API di ElevenLabs (Profilo → API Keys), con permesso per gli agenti.
   - `ELEVENLABS_AGENT_ID`: `agent_8101mac6vnccebhvjjycv33efm8c`
3. Fai **Redeploy** e apri l'indirizzo che Vercel ti dà.
4. Quando tutto funziona, su ElevenLabs attiva l'autenticazione dell'agente (Agent → Security → Enable authentication). Così il link pubblico smette di funzionare e l'agente risponde solo passando da Brain.

## Memoria (v0.2)

- Tabella `memorie` su Supabase: da creare una volta con `sql/001_memoria.sql` nello SQL Editor.
- All'apertura della chiamata `api/sessione.js` legge gli ultimi ricordi e li passa all'agente (variabili `memoria` e `oggi`).
- Durante la chiamata l'agente usa lo strumento `memoria` (`api/memoria.js`) per salvare, cercare o dimenticare un ricordo.
- A fine chiamata ElevenLabs manda il riassunto a `api/fine-chiamata.js`, che lo salva come ricordo.

Variabili d'ambiente aggiuntive su Vercel:
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
- `BRAIN_TOOL_SECRET` (uguale al segreto dello strumento su ElevenLabs)
- `ELEVENLABS_WEBHOOK_SECRET` (dato da ElevenLabs quando si crea il webhook)

## Sull'iPhone

Apri l'indirizzo in Safari → Condividi → **Aggiungi alla schermata Home**.

## Prossimi passi

- Login vero al posto del codice.
- Collegamenti a Microsoft 365 (calendario e posta) e HubSpot, e briefing del giorno passato all'agente vocale.
- Dati personali e carattere separati dal codice, così il software potrà servire anche altri clienti.
