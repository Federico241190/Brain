// Posta non letta per la plancia. Richiede il codice di accesso.
import { codiceValido, attesa } from "../lib/accesso.js";
import { msPronto, collegato, nonLette } from "../lib/microsoft.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ errore: "Metodo non consentito" });
  if (!codiceValido(req.headers["x-brain-key"])) { await attesa(800); return res.status(401).json({ errore: "Codice di accesso non valido" }); }
  if (!msPronto() || !(await collegato())) return res.status(200).json({ collegata: false, totale: 0, mail: [] });
  try {
    const { totale, mail } = await nonLette(8);
    return res.status(200).json({ collegata: true, totale, mail: mail.map(({ id, ...m }) => m) });
  } catch (e) {
    return res.status(200).json({ collegata: false, totale: 0, mail: [], errore: String(e.message || e).slice(0, 160) });
  }
}
