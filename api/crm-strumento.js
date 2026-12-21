// Strumento "crm" chiamato dall'agente vocale. Autenticato con x-brain-tool.
import { timingSafeEqual } from "node:crypto";
import {
  compiti, creaCompito, completaCompito, rimandaCompito, trattativeAperte, cercaAziende, schedaAzienda, creaNota,
  formattaCompiti, formattaTrattative, formattaScheda,
} from "../lib/hubspot.js";

function autorizzato(req) {
  const atteso = (process.env.BRAIN_TOOL_SECRET || "").trim();
  const dato = String(req.headers["x-brain-tool"] || "").trim();
  if (!atteso || !dato) return false;
  const a = Buffer.from(dato), b = Buffer.from(atteso);
  return a.length === b.length && timingSafeEqual(a, b);
}
const GIORNO = /^\d{4}-\d{2}-\d{2}$/;

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ esito: "metodo non consentito" });
  if (!autorizzato(req)) return res.status(401).json({ esito: "non autorizzato" });
  const b = req.body || {};
  const azione = String(b.azione || "").toLowerCase();
  try {
    if (azione === "compiti") return res.status(200).json({ esito: "ok", compiti: formattaCompiti(await compiti()) });
    if (azione === "trattative") return res.status(200).json({ esito: "ok", trattative: formattaTrattative(await trattativeAperte(), 20) });
    if (azione === "cerca") {
      const t = String(b.testo || "").trim();
      if (!t) return res.status(400).json({ esito: "manca il nome da cercare" });
      const v = await cercaAziende(t);
      return res.status(200).json({ esito: v.length ? "ok" : "nessuna azienda trovata", aziende: v.map((a) => `${a.nome}${a.citta ? " (" + a.citta + ")" : ""} [id ${a.id}]`).join("\n") });
    }
    if (azione === "scheda") {
      if (!b.id) return res.status(400).json({ esito: "manca l'id dell'azienda (usa prima cerca)" });
      return res.status(200).json({ esito: "ok", scheda: formattaScheda(await schedaAzienda(String(b.id))) });
    }
    if (azione === "nota") {
      const t = String(b.testo || "").trim();
      if (!b.id || !t) return res.status(400).json({ esito: "servono id dell'azienda e testo della nota" });
      await creaNota(String(b.id), t);
      return res.status(200).json({ esito: "nota salvata sull'azienda" });
    }
    if (azione === "compito") {
      const t = String(b.titolo || "").trim();
      if (!t || !GIORNO.test(b.scadenza || "")) return res.status(400).json({ esito: "servono titolo e scadenza (AAAA-MM-GG)" });
      await creaCompito({ titolo: t, scadenza: b.scadenza, nota: b.testo, aziendaId: b.id });
      return res.status(200).json({ esito: "attività creata", titolo: t, scadenza: b.scadenza });
    }
    if (azione === "completa") {
      if (!b.id) return res.status(400).json({ esito: "manca l'id dell'attività" });
      await completaCompito(String(b.id));
      return res.status(200).json({ esito: "attività completata" });
    }
    if (azione === "rimanda") {
      if (!b.id || !GIORNO.test(b.scadenza || "")) return res.status(400).json({ esito: "servono id dell'attività e nuova scadenza (AAAA-MM-GG)" });
      await rimandaCompito(String(b.id), b.scadenza);
      return res.status(200).json({ esito: "attività rimandata", scadenza: b.scadenza });
    }
    return res.status(400).json({ esito: "azione sconosciuta: compiti, trattative, cerca, scheda, nota, compito, completa, rimanda" });
  } catch (e) {
    return res.status(500).json({ esito: "errore del CRM", dettaglio: String(e.message || e).slice(0, 200) });
  }
}
