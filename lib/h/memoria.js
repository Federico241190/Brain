// Strumento "memoria" chiamato dall'agente vocale durante la conversazione.
// Azioni: salva, cerca, dimentica.
//
// Variabili d'ambiente:
//   BRAIN_TOOL_SECRET   segreto condiviso con lo strumento su ElevenLabs
//                       (arriva nell'intestazione x-brain-tool)

import { timingSafeEqual } from "node:crypto";
import { salvaMemoria, cercaMemorie, disattivaMemoria, formattaMemorie } from "../supabase.js";
import { cercaOvunque, formattaRisultati, preparaIncontro } from "../richiamo.js";

const TIPI = ["fatto", "preferenza", "decisione", "promemoria"];

function autorizzato(req) {
  const atteso = (process.env.BRAIN_TOOL_SECRET || "").trim();
  const dato = String(req.headers["x-brain-tool"] || "").trim();
  if (!atteso || !dato) return false;
  const a = Buffer.from(dato), b = Buffer.from(atteso);
  return a.length === b.length && timingSafeEqual(a, b);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ esito: "metodo non consentito" });
  if (!autorizzato(req)) return res.status(401).json({ esito: "non autorizzato" });

  const b = req.body || {};
  const azione = String(b.azione || "").toLowerCase();

  try {
    if (azione === "salva") {
      const contenuto = String(b.contenuto || "").trim().slice(0, 2000);
      if (!contenuto) return res.status(400).json({ esito: "manca il contenuto da ricordare" });
      const tipo = TIPI.includes(b.tipo) ? b.tipo : "fatto";
      const m = await salvaMemoria({ tipo, contenuto, fonte: "voce" });
      return res.status(200).json({ esito: "salvato", id: m && m.id });
    }

    if (azione === "cerca") {
      const testo = String(b.testo || b.contenuto || "").trim();
      if (!testo) return res.status(400).json({ esito: "manca il testo da cercare" });
      const righe = await cercaMemorie(testo);
      return res.status(200).json({
        esito: righe.length ? "trovato" : "nessun ricordo trovato",
        ricordi: formattaMemorie(righe, 3000),
      });
    }

    if (azione === "ricorda") {
      const testo = String(b.testo || b.contenuto || "").trim();
      if (!testo) return res.status(400).json({ esito: "manca cosa cercare" });
      const v = await cercaOvunque(testo, 12);
      return res.status(200).json({ esito: v.length ? "trovato" : "niente trovato in nessun archivio", risultati: formattaRisultati(v) });
    }

    if (azione === "prepara") {
      const testo = String(b.testo || b.contenuto || "").trim();
      if (!testo) return res.status(400).json({ esito: "manca l'appuntamento o il nome di chi incontra" });
      const r = await preparaIncontro(testo);
      return res.status(200).json({ esito: r ? "ok" : "non riconosco nessun cliente o persona in archivio per questo incontro", promemoria: r || "" });
    }

    if (azione === "dimentica") {
      const id = Number(b.id);
      if (!id) return res.status(400).json({ esito: "manca l'id del ricordo da dimenticare" });
      await disattivaMemoria(id);
      return res.status(200).json({ esito: "dimenticato", id });
    }

    return res.status(400).json({ esito: "azione sconosciuta: usa salva, cerca, ricorda, prepara o dimentica" });
  } catch (e) {
    return res.status(500).json({ esito: "errore della memoria", dettaglio: String(e.message || e).slice(0, 200) });
  }
}
