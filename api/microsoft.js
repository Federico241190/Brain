// Accesso Microsoft: avvio e ritorno.
import inizio from "../lib/h/ms-inizio.js";
import ritorno from "../lib/h/ms-ritorno.js";

export default function handler(req, res) {
  const p = String((req.query && req.query.passo) || "");
  if (p === "inizio") return inizio(req, res);
  if (p === "ritorno") return ritorno(req, res);
  return res.status(404).json({ errore: "passo sconosciuto" });
}
