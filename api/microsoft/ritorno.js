// Ritorno da Microsoft dopo l'accesso: salva il collegamento e torna alla plancia.
import { scambiaCodice } from "../../lib/microsoft.js";
import { firmaValida } from "../../lib/cifra.js";

function torna(res, esito) {
  res.setHeader("Set-Cookie", "ms_state=; Path=/api/microsoft; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
  res.statusCode = 302;
  res.setHeader("Location", "/?outlook=" + encodeURIComponent(esito));
  res.end();
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const q = req.query || {};
  if (q.error) return torna(res, "annullato");
  const [ts, nonce, sig] = String(q.state || "").split(".");
  const cookie = (req.headers.cookie || "").split(";").map((c) => c.trim()).find((c) => c.startsWith("ms_state="));
  const atteso = cookie ? cookie.slice(9) : "";
  const fresco = Date.now() - Number(ts) < 10 * 60 * 1000;
  if (!q.code || !nonce || nonce !== atteso || !fresco || !firmaValida(ts + "." + nonce, sig)) return torna(res, "non-valido");
  try {
    await scambiaCodice(String(q.code));
    return torna(res, "ok");
  } catch (e) {
    console.error("ritorno microsoft", e.message);
    return torna(res, "errore");
  }
}
