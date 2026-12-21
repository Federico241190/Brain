// Cifratura dei token salvati nel database e firma di piccoli valori.
// Variabile d'ambiente: BRAIN_CRYPTO_KEY (32 byte in base64).
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

function chiave() {
  const k = Buffer.from((process.env.BRAIN_CRYPTO_KEY || "").trim(), "base64");
  if (k.length !== 32) throw new Error("BRAIN_CRYPTO_KEY mancante o non valida");
  return k;
}

export function cifra(oggetto) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chiave(), iv);
  const dati = Buffer.concat([c.update(JSON.stringify(oggetto), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), dati].map((b) => b.toString("base64")).join(".");
}

export function decifra(testo) {
  const [iv, tag, dati] = String(testo).split(".").map((s) => Buffer.from(s, "base64"));
  const d = createDecipheriv("aes-256-gcm", chiave(), iv);
  d.setAuthTag(tag);
  return JSON.parse(Buffer.concat([d.update(dati), d.final()]).toString("utf8"));
}

export function firma(valore) {
  return createHmac("sha256", chiave()).update(String(valore)).digest("base64url");
}

export function firmaValida(valore, sig) {
  const a = Buffer.from(firma(valore)), b = Buffer.from(String(sig || ""));
  return a.length === b.length && timingSafeEqual(a, b);
}

export const casuale = (n = 24) => randomBytes(n).toString("base64url");
