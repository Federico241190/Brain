// Controllo del codice di accesso personale (intestazione x-brain-key).
import { timingSafeEqual } from "node:crypto";

export function codiceValido(dato) {
  const atteso = (process.env.BRAIN_ACCESS_CODE || "").trim();
  if (!atteso || typeof dato !== "string") return false;
  const a = Buffer.from(dato.trim());
  const b = Buffer.from(atteso);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const attesa = (ms) => new Promise((r) => setTimeout(r, ms));
