// Avvia il collegamento a Outlook: restituisce l'indirizzo di accesso Microsoft.
import { codiceValido, attesa } from "../../lib/accesso.js";
import { urlAccesso, msPronto } from "../../lib/microsoft.js";
import { casuale, firma } from "../../lib/cifra.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ errore: "Metodo non consentito" });
  if (!codiceValido(req.headers["x-brain-key"])) { await attesa(800); return res.status(401).json({ errore: "Codice di accesso non valido" }); }
  if (!msPronto()) return res.status(500).json({ errore: "Mancano le chiavi Microsoft su Vercel" });
  try {
    const nonce = casuale();
    const state = Date.now() + "." + nonce;
    res.setHeader("Set-Cookie", `ms_state=${nonce}; Path=/api/microsoft; HttpOnly; Secure; SameSite=Lax; Max-Age=600`);
    return res.status(200).json({ url: urlAccesso(state + "." + firma(state)) });
  } catch (e) {
    return res.status(500).json({ errore: String(e.message || e) });
  }
}
