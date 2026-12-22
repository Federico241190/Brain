// Persone per la plancia: gruppi del cervello e scheda. Richiede il codice di accesso.
import { codiceValido, attesa } from "../accesso.js";
import { dbPronto } from "../supabase.js";
import { gruppiPersone, schedaPersona } from "../persone.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ errore: "Metodo non consentito" });
  if (!codiceValido(req.headers["x-brain-key"])) { await attesa(800); return res.status(401).json({ errore: "Codice di accesso non valido" }); }
  if (!dbPronto()) return res.status(200).json({ collegato: false, errore: "Database non collegato" });
  const b = req.body || {};
  try {
    if (b.id) return res.status(200).json({ collegato: true, scheda: await schedaPersona(b.id) });
    return res.status(200).json({ collegato: true, ...(await gruppiPersone()) });
  } catch (e) {
    return res.status(200).json({ collegato: false, errore: String(e.message || e).slice(0, 200) });
  }
}
