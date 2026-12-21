// Strumento "agenda" chiamato dall'agente vocale: leggi, crea, sposta.
// Autenticato con l'intestazione x-brain-tool (BRAIN_TOOL_SECRET).
import { timingSafeEqual } from "node:crypto";
import { eventi, creaEvento, spostaEvento, formattaEventi, giornoLocale } from "../lib/microsoft.js";

function autorizzato(req) {
  const atteso = (process.env.BRAIN_TOOL_SECRET || "").trim();
  const dato = String(req.headers["x-brain-tool"] || "").trim();
  if (!atteso || !dato) return false;
  const a = Buffer.from(dato), b = Buffer.from(atteso);
  return a.length === b.length && timingSafeEqual(a, b);
}

const ORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const GIORNO = /^\d{4}-\d{2}-\d{2}$/;
const dopo = (g) => { const d = new Date(g + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ esito: "metodo non consentito" });
  if (!autorizzato(req)) return res.status(401).json({ esito: "non autorizzato" });
  const b = req.body || {};
  const azione = String(b.azione || "").toLowerCase();
  try {
    if (azione === "leggi") {
      const da = GIORNO.test(b.dal || "") ? b.dal : giornoLocale(0).slice(0, 10);
      const al = GIORNO.test(b.al || "") ? b.al : da;
      const lista = await eventi(da + "T00:00:00", dopo(al) + "T00:00:00");
      return res.status(200).json({ esito: "ok", agenda: formattaEventi(lista) });
    }
    if (azione === "crea") {
      const titolo = String(b.titolo || "").trim();
      if (!titolo || !ORA.test(b.inizio || "") || !ORA.test(b.fine || "")) return res.status(400).json({ esito: "servono titolo, inizio e fine nel formato AAAA-MM-GGTHH:MM" });
      await creaEvento({ titolo, inizio: b.inizio + ":00", fine: b.fine + ":00", luogo: b.luogo });
      return res.status(200).json({ esito: "creato", titolo, inizio: b.inizio, fine: b.fine });
    }
    if (azione === "sposta") {
      const cerca = String(b.titolo || "").trim().toLowerCase();
      if (!cerca || !GIORNO.test(b.giorno || "") || !ORA.test(b.nuovo_inizio || "") || !ORA.test(b.nuova_fine || ""))
        return res.status(400).json({ esito: "servono titolo, giorno attuale (AAAA-MM-GG), nuovo_inizio e nuova_fine (AAAA-MM-GGTHH:MM)" });
      const lista = (await eventi(b.giorno + "T00:00:00", dopo(b.giorno) + "T00:00:00")).filter((e) => e.titolo.toLowerCase().includes(cerca));
      if (lista.length !== 1)
        return res.status(200).json({ esito: lista.length ? "più appuntamenti corrispondono, chiedi quale" : "nessun appuntamento corrisponde", trovati: formattaEventi(lista) });
      await spostaEvento(lista[0].id, b.nuovo_inizio + ":00", b.nuova_fine + ":00");
      return res.status(200).json({ esito: "spostato", titolo: lista[0].titolo, nuovo_inizio: b.nuovo_inizio, nuova_fine: b.nuova_fine });
    }
    return res.status(400).json({ esito: "azione sconosciuta: usa leggi, crea o sposta" });
  } catch (e) {
    if (e.scollegato) return res.status(200).json({ esito: "Outlook non è ancora collegato" });
    return res.status(500).json({ esito: "errore dell'agenda", dettaglio: String(e.message || e).slice(0, 200) });
  }
}
