// Agenda di oggi e dei prossimi giorni, per la plancia. Richiede il codice di accesso.
import { codiceValido, attesa } from "../lib/accesso.js";
import { msPronto, collegato, eventi, giornoLocale } from "../lib/microsoft.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ errore: "Metodo non consentito" });
  if (!codiceValido(req.headers["x-brain-key"])) { await attesa(800); return res.status(401).json({ errore: "Codice di accesso non valido" }); }
  if (!msPronto()) return res.status(200).json({ configurato: false, collegata: false, eventi: [] });
  if (!(await collegato())) return res.status(200).json({ configurato: true, collegata: false, eventi: [] });
  try {
    const lista = await eventi(giornoLocale(0), giornoLocale(3));
    return res.status(200).json({ configurato: true, collegata: true, eventi: lista.map(({ id, ...e }) => e) });
  } catch (e) {
    return res.status(200).json({ configurato: true, collegata: false, eventi: [], errore: String(e.message || e).slice(0, 160) });
  }
}
