// Clienti per la plancia: gruppi del cervello e dossier. Richiede il codice di accesso.
import { codiceValido, attesa } from "../accesso.js";
import { hsPronto } from "../hubspot.js";
import { gruppiClienti, dossierCliente } from "../clienti.js";

const cache = new Map();
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ errore: "Metodo non consentito" });
  if (!codiceValido(req.headers["x-brain-key"])) { await attesa(800); return res.status(401).json({ errore: "Codice di accesso non valido" }); }
  if (!hsPronto()) return res.status(200).json({ collegato: false });
  const b = req.body || {};
  try {
    if (b.id) return res.status(200).json({ collegato: true, dossier: await dossierCliente(String(b.id)) });
    const dim = String(b.dim || "situazione");
    const k = "g:" + dim, c = cache.get(k);
    if (c && Date.now() - c.t < 10 * 60 * 1000) return res.status(200).json({ collegato: true, gruppi: c.v });
    const v = await gruppiClienti(dim);
    cache.set(k, { t: Date.now(), v });
    return res.status(200).json({ collegato: true, gruppi: v });
  } catch (e) {
    return res.status(200).json({ collegato: false, errore: String(e.message || e).slice(0, 200) });
  }
}
