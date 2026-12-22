// Unica funzione per gli strumenti dell'agente vocale (limite di funzioni del piano Vercel).
import memoria from "../lib/h/memoria.js";
import agenda from "../lib/h/agenda-strumento.js";
import posta from "../lib/h/posta-strumento.js";
import crm from "../lib/h/crm-strumento.js";
import hubspot from "../lib/h/hubspot-strumento.js";
import lavoro from "../lib/h/lavoro-strumento.js";
import clienti from "../lib/h/clienti-strumento.js";
import persone from "../lib/h/persone-strumento.js";

const H = { memoria, agenda, posta, crm, hubspot, lavoro, clienti, persone };

export default function handler(req, res) {
  const h = H[String((req.query && req.query.nome) || "")];
  if (!h) return res.status(404).json({ esito: "strumento sconosciuto" });
  return h(req, res);
}
