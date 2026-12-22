// Apre una conversazione vocale con l'agente ElevenLabs di Brain.
// La chiave di ElevenLabs resta qui sul server: la pagina riceve solo
// un indirizzo firmato, valido per una singola conversazione.
//
// Variabili d'ambiente (impostate su Vercel, mai nel codice):
//   BRAIN_ACCESS_CODE     codice di accesso personale
//   ELEVENLABS_API_KEY    chiave API di ElevenLabs
//   ELEVENLABS_AGENT_ID   id dell'agente (es. agent_8101...)

import { codiceValido } from "../lib/accesso.js";
import { hsPronto, compiti, trattativeAperte, formattaCompiti, formattaTrattative } from "../lib/hubspot.js";
import { dbPronto, leggiMemorie, formattaMemorie } from "../lib/supabase.js";
import { ricorrenzeVicine, formattaRicorrenze } from "../lib/persone.js";
import { promemoriaAppuntamenti, impegniInScadenza } from "../lib/richiamo.js";
import { msPronto, eventi, formattaEventi, giornoLocale, nonLette, formattaPosta } from "../lib/microsoft.js";

function oggi() {
  return new Date().toLocaleString("it-IT", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
    hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome",
  });
}

async function agendaPerChiamata() {
  if (!msPronto()) return "Calendario non collegato.";
  try {
    return formattaEventi(await eventi(giornoLocale(0), giornoLocale(3)));
  } catch (e) {
    return e.scollegato ? "Calendario non collegato." : "Calendario momentaneamente non raggiungibile.";
  }
}

async function postaPerChiamata() {
  if (!msPronto()) return "Posta non collegata.";
  try {
    const { totale, mail } = await nonLette(10);
    return totale ? totale + " mail non lette in arrivo. Le più recenti:\n" + formattaPosta(mail) : "Nessuna mail non letta.";
  } catch (e) {
    return e.scollegato ? "Posta non collegata." : "Posta momentaneamente non raggiungibile.";
  }
}

async function crmPerChiamata() {
  if (!hsPronto()) return "CRM non collegato.";
  try {
    const [c, t] = await Promise.all([compiti(), trattativeAperte()]);
    return "Attività in scadenza (oggi, domani e scadute):\n" + formattaCompiti(c.slice(0, 15)) + "\n\n" + formattaTrattative(t, 8);
  } catch (e) {
    return "CRM momentaneamente non raggiungibile.";
  }
}

async function memoriaPerChiamata() {
  if (!dbPronto()) return "Memoria non ancora collegata.";
  try {
    const entro = (p, ms) => Promise.race([p.catch(() => ""), new Promise((r) => setTimeout(() => r(""), ms))]);
    const [m, ric, app, imp] = await Promise.all([
      leggiMemorie(60), ricorrenzeVicine(14).catch(() => []),
      entro(promemoriaAppuntamenti(), 6000), entro(impegniInScadenza(7), 3000),
    ]);
    const r = formattaRicorrenze(ric);
    return formattaMemorie(m)
      + (app ? "\n\nDA RICORDARE PER GLI APPUNTAMENTI DI OGGI E DOMANI (dal dossier clienti e dall'archivio persone):\n" + app : "")
      + (imp ? "\n\nIMPEGNI CON I CLIENTI IN SCADENZA O SCADUTI:\n" + imp : "")
      + (r ? "\n\nRICORRENZE NEI PROSSIMI 14 GIORNI (archivio Persone):\n" + r : "");
  } catch (e) {
    return "Memoria momentaneamente non raggiungibile.";
  }
}


export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.status(405).json({ errore: "Metodo non consentito" });
    return;
  }

  const codice = req.headers["x-brain-key"];
  if (!codiceValido(codice)) {
    // piccola attesa contro i tentativi a raffica
    await new Promise((r) => setTimeout(r, 800));
    res.status(401).json({ errore: "Codice di accesso non valido" });
    return;
  }

  // Solo verifica del codice (schermata di accesso)
  if (req.query && req.query.verifica === "1") {
    res.status(200).json({ ok: true });
    return;
  }

  const apiKey = (process.env.ELEVENLABS_API_KEY || "").trim();
  const agentId = (process.env.ELEVENLABS_AGENT_ID || "").trim();
  if (!apiKey || !agentId) {
    res.status(500).json({ errore: "Configurazione ElevenLabs mancante sul server" });
    return;
  }

  try {
    const r = await fetch(
      "https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=" +
        encodeURIComponent(agentId),
      { headers: { "xi-api-key": apiKey } }
    );
    if (!r.ok) {
      let det = "";
      try { const e = await r.json(); det = (e.detail && (e.detail.status || e.detail.message)) || ""; } catch (_) {}
      res.status(502).json({ errore: "ElevenLabs non risponde (" + r.status + (det ? ": " + det : "") + ")" });
      return;
    }
    const dati = await r.json();
    const [memoria, agenda, posta, crm] = await Promise.all([memoriaPerChiamata(), agendaPerChiamata(), postaPerChiamata(), crmPerChiamata()]);
    res.status(200).json({ signedUrl: dati.signed_url, memoria, agenda, posta, crm, oggi: oggi() });
  } catch (e) {
    res.status(502).json({ errore: "Collegamento a ElevenLabs non riuscito" });
  }
}
