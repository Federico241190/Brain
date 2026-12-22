// Strumento "clienti" dell'agente vocale: dossier, informazioni dette a voce, impegni. Autenticato con x-brain-tool.
import { timingSafeEqual } from "node:crypto";
import { trovaAzienda, dossierCliente, dossierPerVoce, nuovoFatto, elencoImpegni } from "../clienti.js";
import { aggiornaFatto } from "../supabase.js";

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
  const dubbio = (r) => res.status(200).json({ esito: "più aziende corrispondono: chiedi a Federico quale, poi richiama con l'id", aziende: r.scelta.join("\n") });
  try {
    if (azione === "dossier") {
      const a = await trovaAzienda(b.cliente);
      if (a.errore) return res.status(200).json({ esito: a.errore });
      if (a.scelta) return dubbio(a);
      return res.status(200).json({ esito: "ok", dossier: dossierPerVoce(await dossierCliente(a.id)) });
    }
    if (azione === "salva") {
      const sc = b.scadenza && GIORNO.test(String(b.scadenza)) ? String(b.scadenza) : null;
      const r = await nuovoFatto({ cliente: b.cliente, categoria: String(b.categoria || "").toLowerCase(), testo: b.testo, scadenza: sc });
      if (r.errore) return res.status(200).json({ esito: r.errore });
      if (r.scelta) return dubbio(r);
      return res.status(200).json({ esito: `salvato nel dossier di ${r.azienda}${r.nota ? " e copiato come nota in HubSpot" : " (nota HubSpot non riuscita)"}` });
    }
    if (azione === "impegni") {
      const r = await elencoImpegni(b.cliente);
      if (r.errore) return res.status(200).json({ esito: r.errore });
      if (r.scelta) return dubbio(r);
      return res.status(200).json({ esito: "ok", impegni: r.impegni.join("\n") || "nessun impegno aperto" });
    }
    if (azione === "impegno_fatto") {
      if (!b.id) return res.status(400).json({ esito: "manca l'id dell'impegno" });
      await aggiornaFatto(b.id, { stato: "fatto" });
      return res.status(200).json({ esito: "impegno segnato come fatto" });
    }
    return res.status(400).json({ esito: "azione sconosciuta: usa dossier, salva, impegni o impegno_fatto" });
  } catch (e) {
    return res.status(200).json({ esito: "errore: " + String(e.message || e).slice(0, 200) });
  }
}
