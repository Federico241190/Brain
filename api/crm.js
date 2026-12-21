// Attività e trattative HubSpot per la plancia. Richiede il codice di accesso.
import { codiceValido, attesa } from "../lib/accesso.js";
import { hsPronto, compiti, trattativeAperte } from "../lib/hubspot.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ errore: "Metodo non consentito" });
  if (!codiceValido(req.headers["x-brain-key"])) { await attesa(800); return res.status(401).json({ errore: "Codice di accesso non valido" }); }
  if (!hsPronto()) return res.status(200).json({ collegato: false });
  try {
    const [c, t] = await Promise.all([compiti(), trattativeAperte()]);
    return res.status(200).json({
      collegato: true,
      compiti: c.slice(0, 12).map(({ id, ...x }) => x),
      trattative: { totale: t.totale, valore: t.valore, prossime: t.lista.slice(0, 5).map(({ id, ...x }) => x) },
    });
  } catch (e) {
    return res.status(200).json({ collegato: false, errore: String(e.message || e).slice(0, 160) });
  }
}
