// Strumento "hubspot" per l'agente vocale: accesso completo agli oggetti del CRM.
// Leggere, cercare, creare, modificare, associare, eliminare (nel cestino di HubSpot).
import { timingSafeEqual } from "node:crypto";
import { proprieta, cercaOggetti, leggiOggetto, creaOggetto, modificaOggetto, eliminaOggetto, associa } from "../lib/hubspot.js";

function autorizzato(req) {
  const atteso = (process.env.BRAIN_TOOL_SECRET || "").trim();
  const dato = String(req.headers["x-brain-tool"] || "").trim();
  if (!atteso || !dato) return false;
  const a = Buffer.from(dato), b = Buffer.from(atteso);
  return a.length === b.length && timingSafeEqual(a, b);
}

function oggettoJson(v) {
  if (!v) return {};
  if (typeof v === "object") return v;
  try { const o = JSON.parse(v); return o && typeof o === "object" ? o : {}; } catch { return {}; }
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ esito: "metodo non consentito" });
  if (!autorizzato(req)) return res.status(401).json({ esito: "non autorizzato" });
  const b = req.body || {};
  const az = String(b.azione || "").toLowerCase();
  try {
    if (!b.tipo) return res.status(400).json({ esito: "manca il tipo di oggetto (aziende, contatti, trattative, attivita, note, chiamate, riunioni, ticket, prodotti, righe, preventivi, lead)" });
    if (az === "proprieta") return res.status(200).json({ esito: "ok", proprieta: await proprieta(b.tipo, b.testo || "") });
    if (az === "cerca") return res.status(200).json({ esito: "ok", ...(await cercaOggetti(b.tipo, b.testo, oggettoJson(b.filtri))) });
    if (az === "leggi") {
      if (!b.id) return res.status(400).json({ esito: "manca l'id" });
      const nomi = b.campi ? String(b.campi).split(/[,\s]+/).filter(Boolean) : null;
      return res.status(200).json({ esito: "ok", ...(await leggiOggetto(b.tipo, b.id, nomi)) });
    }
    if (az === "crea") {
      const p = oggettoJson(b.valori);
      if (!Object.keys(p).length) return res.status(400).json({ esito: "mancano i valori (oggetto JSON nome_proprietà: valore)" });
      return res.status(200).json({ esito: "creato", ...(await creaOggetto(b.tipo, p, b.associa_tipo, b.associa_id)) });
    }
    if (az === "modifica") {
      const p = oggettoJson(b.valori);
      if (!b.id || !Object.keys(p).length) return res.status(400).json({ esito: "servono id e valori" });
      return res.status(200).json({ esito: "modificato", ...(await modificaOggetto(b.tipo, b.id, p)) });
    }
    if (az === "associa") {
      if (!b.id || !b.associa_tipo || !b.associa_id) return res.status(400).json({ esito: "servono id, associa_tipo e associa_id" });
      await associa(b.tipo, b.id, b.associa_tipo, b.associa_id);
      return res.status(200).json({ esito: "associati" });
    }
    if (az === "elimina") {
      if (!b.id) return res.status(400).json({ esito: "manca l'id" });
      if (b.conferma !== true && b.conferma !== "true") return res.status(400).json({ esito: "eliminazione non eseguita: serve conferma=true dopo il sì esplicito di Federico" });
      return res.status(200).json({ esito: "eliminato (recuperabile per 90 giorni dal cestino di HubSpot)", ...(await eliminaOggetto(b.tipo, b.id)) });
    }
    return res.status(400).json({ esito: "azione sconosciuta: proprieta, cerca, leggi, crea, modifica, associa, elimina" });
  } catch (e) {
    return res.status(500).json({ esito: "errore HubSpot", dettaglio: String(e.message || e).slice(0, 240) });
  }
}
