// Ultimi ricordi di FIM, per il cruscotto della pagina. Richiede il codice di accesso.
import { codiceValido, attesa } from "../lib/accesso.js";
import { dbPronto, leggiMemorie } from "../lib/supabase.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ errore: "Metodo non consentito" });
  if (!codiceValido(req.headers["x-brain-key"])) {
    await attesa(800);
    return res.status(401).json({ errore: "Codice di accesso non valido" });
  }
  if (!dbPronto()) return res.status(200).json({ collegata: false, ricordi: [] });
  try {
    const ricordi = await leggiMemorie(20);
    return res.status(200).json({ collegata: true, ricordi });
  } catch (e) {
    return res.status(200).json({ collegata: false, ricordi: [], errore: "Memoria non raggiungibile" });
  }
}
