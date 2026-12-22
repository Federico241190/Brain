// Unica funzione per i dati della plancia.
import ricordi from "../lib/h/ricordi.js";
import agenda from "../lib/h/agenda.js";
import posta from "../lib/h/posta.js";
import crm from "../lib/h/crm.js";
import clienti from "../lib/h/clienti.js";

const H = { ricordi, agenda, posta, crm, clienti };

export default function handler(req, res) {
  const h = H[String((req.query && req.query.nome) || "")];
  if (!h) return res.status(404).json({ errore: "sezione sconosciuta" });
  return h(req, res);
}
