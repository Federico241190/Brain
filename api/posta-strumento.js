// Strumento "posta" chiamato dall'agente vocale: leggi, cerca, apri, bozza, invia.
// L'invio avviene solo su una bozza già creata e riletta a Federico.
import { timingSafeEqual } from "node:crypto";
import { nonLette, cercaPosta, apriPosta, creaBozza, inviaBozza, formattaPosta } from "../lib/microsoft.js";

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
    if (azione === "leggi") {
      const { totale, mail } = await nonLette(12);
      return res.status(200).json({ esito: "ok", non_lette: totale, mail: formattaPosta(mail, true) });
    }
    if (azione === "cerca") {
      const t = String(b.testo || "").trim();
      if (!t) return res.status(400).json({ esito: "manca il testo da cercare" });
      return res.status(200).json({ esito: "ok", mail: formattaPosta(await cercaPosta(t), true) });
    }
    if (azione === "apri") {
      if (!b.id) return res.status(400).json({ esito: "manca l'id della mail" });
      const m = await apriPosta(String(b.id));
      return res.status(200).json({ esito: "ok", da: m.da + " <" + m.email + ">", a: m.a, cc: m.cc, oggetto: m.oggetto, ricevuta: m.ricevuta, allegati: m.allegati, testo: m.testo });
    }
    if (azione === "bozza") {
      const testo = String(b.testo || "").trim();
      if (!testo) return res.status(400).json({ esito: "manca il testo della mail" });
      if (!b.risposta_a && (!b.a || !b.oggetto)) return res.status(400).json({ esito: "per una mail nuova servono destinatario (a) e oggetto" });
      const d = await creaBozza({ rispostaA: b.risposta_a ? String(b.risposta_a) : null, a: b.a, oggetto: b.oggetto, testo });
      return res.status(200).json({ esito: "bozza salvata in Outlook, non ancora inviata", bozza_id: d.id, a: d.a, oggetto: d.oggetto, testo });
    }
    if (azione === "invia") {
      if (!b.bozza_id) return res.status(400).json({ esito: "manca bozza_id" });
      const r = await inviaBozza(String(b.bozza_id));
      return res.status(200).json({ esito: "inviata", a: r.a, oggetto: r.oggetto });
    }
    return res.status(400).json({ esito: "azione sconosciuta: usa leggi, cerca, apri, bozza o invia" });
  } catch (e) {
    if (e.scollegato) return res.status(200).json({ esito: "Outlook non è collegato" });
    return res.status(500).json({ esito: "errore della posta", dettaglio: String(e.message || e).slice(0, 200) });
  }
}
