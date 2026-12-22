// Strumento "persone" dell'agente vocale: schede delle persone, episodi, passioni, ricorrenze.
// Autenticato con x-brain-tool. Tutto resta privato in Supabase.
import { timingSafeEqual } from "node:crypto";
import { trovaPersona, nuovaPersona, aggiornaPersona, annota, cercaNote, disattivaNota, ricorrenzeVicine, formattaRicorrenze, schedaPersona, schedaPerVoce } from "../persone.js";
import { trovaAzienda } from "../clienti.js";
import { hsPronto } from "../hubspot.js";

function autorizzato(req) {
  const atteso = (process.env.BRAIN_TOOL_SECRET || "").trim();
  const dato = String(req.headers["x-brain-tool"] || "").trim();
  if (!atteso || !dato) return false;
  const a = Buffer.from(dato), b = Buffer.from(atteso);
  return a.length === b.length && timingSafeEqual(a, b);
}
const it = (d) => { const [y, m, g] = String(d).slice(0, 10).split("-"); return `${g}/${m}/${y}`; };

async function studio(nome) {
  if (!nome || !hsPronto()) return { azienda: nome || null };
  try { const a = await trovaAzienda(nome); if (a.id) return { azienda: a.nome, aziendaId: a.id }; } catch {}
  return { azienda: nome };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ esito: "metodo non consentito" });
  if (!autorizzato(req)) return res.status(401).json({ esito: "non autorizzato" });
  const b = req.body || {};
  const azione = String(b.azione || "").toLowerCase();
  const ok = (o) => res.status(200).json(o);
  const chi = async () => {
    const t = await trovaPersona(b.persona);
    if (t.scelta) { ok({ esito: "più persone corrispondono: chiedi a Federico quale, poi richiama con l'id", persone: t.scelta.join("\n") }); return null; }
    if (t.errore) { ok({ esito: t.errore }); return null; }
    return t.persona;
  };
  try {
    if (azione === "scheda") {
      const p = await chi(); if (!p) return;
      return ok({ esito: "ok", scheda: schedaPerVoce(await schedaPersona(p.id)) });
    }
    if (azione === "nuova") {
      const s = String(b.gruppo || "").toLowerCase() === "clienti" || b.studio ? await studio(b.studio) : {};
      const r = await nuovaPersona({ nome: b.nome, gruppo: String(b.gruppo || "").toLowerCase(), relazione: b.relazione, alias: b.alias, compleanno: b.compleanno, ...s });
      if (r.errore) return ok({ esito: r.errore });
      return ok({ esito: `scheda creata per ${r.persona.nome}`, id: r.persona.id });
    }
    if (azione === "aggiorna") {
      const p = await chi(); if (!p) return;
      const s = b.studio ? await studio(b.studio) : {};
      const r = await aggiornaPersona(p.id, { ...b, gruppo: b.gruppo && String(b.gruppo).toLowerCase(), ...s });
      return ok({ esito: r.errore || `scheda di ${p.nome} aggiornata` });
    }
    if (azione === "annota") {
      const p = await chi(); if (!p) return;
      const r = await annota({ personaId: p.id, tipo: String(b.tipo || "episodio").toLowerCase(), testo: b.testo, quando: b.quando, ricorrenza: b.ricorrenza });
      return ok({ esito: r.errore || `salvato nella scheda di ${p.nome}`, id: r.id });
    }
    if (azione === "cerca") {
      let pid = null, nome = "";
      if (b.persona) { const p = await chi(); if (!p) return; pid = p.id; nome = p.nome; }
      const v = await cercaNote({ personaId: pid, testo: b.testo, dal: b.dal, al: b.al });
      return ok({ esito: v.length ? "trovato" : `niente trovato${nome ? " per " + nome : ""}`, note: v.map((n) => `[id ${n.id}] ${it(n.quando)} · ${n.persone ? n.persone.nome : ""} · ${n.tipo}: ${n.testo}`).join("\n") });
    }
    if (azione === "ricorrenze") {
      const g = Math.min(Math.max(Number(b.giorni) || 30, 1), 366);
      const v = await ricorrenzeVicine(g);
      return ok({ esito: "ok", ricorrenze: formattaRicorrenze(v) || `nessuna ricorrenza nei prossimi ${g} giorni` });
    }
    if (azione === "dimentica") {
      if (!b.id) return ok({ esito: "manca l'id della nota (lo trovi con cerca)" });
      await disattivaNota(b.id);
      return ok({ esito: "nota dimenticata" });
    }
    return res.status(400).json({ esito: "azione sconosciuta: usa scheda, nuova, aggiorna, annota, cerca, ricorrenze o dimentica" });
  } catch (e) {
    return ok({ esito: "errore: " + String(e.message || e).slice(0, 200) });
  }
}
