// Modalità Ascolto per la pagina: inizia, pezzo (audio base64), fine, elenco, dettaglio.
// Richiede il codice di accesso (x-brain-key).
import { codiceValido, attesa } from "../accesso.js";
import { dbPronto } from "../supabase.js";
import { nuovaRiunione, trascrivi, salvaPezzo, chiudiRiunione, elencoRiunioni, riunione, riunioneInRami, claudePronto } from "../riunioni.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ errore: "Metodo non consentito" });
  if (!codiceValido(req.headers["x-brain-key"])) { await attesa(800); return res.status(401).json({ errore: "Codice di accesso non valido" }); }
  if (!dbPronto()) return res.status(200).json({ ok: false, errore: "Database non collegato" });
  const b = req.body || {};
  const azione = String(b.azione || "");
  try {
    if (azione === "inizia") {
      const r = await nuovaRiunione(b.titolo || "");
      return res.status(200).json({ ok: true, id: r.id, sintesiPronta: claudePronto() });
    }
    if (azione === "pezzo") {
      if (!b.id || b.n == null || !b.audio) return res.status(400).json({ ok: false, errore: "pezzo incompleto" });
      const testo = await trascrivi(String(b.audio), String(b.tipo || "audio/webm"));
      const r = await salvaPezzo(b.id, b.n, testo);
      return res.status(200).json({ ok: true, testo, fine: r.fine });
    }
    if (azione === "fine") {
      const r = await chiudiRiunione(b.id, { clienteIndicato: b.cliente });
      return res.status(200).json({ ok: true, riunione: riunioneInRami(r) });
    }
    if (azione === "elenco") return res.status(200).json({ ok: true, riunioni: await elencoRiunioni(20) });
    if (azione === "dettaglio") {
      const r = await riunione(b.id);
      if (!r) return res.status(200).json({ ok: false, errore: "riunione non trovata" });
      return res.status(200).json({ ok: true, riunione: riunioneInRami(r) });
    }
    return res.status(400).json({ ok: false, errore: "azione sconosciuta" });
  } catch (e) {
    return res.status(200).json({ ok: false, errore: String(e.message || e).slice(0, 300) });
  }
}
