// Webhook di ElevenLabs a fine chiamata: salva in memoria il riassunto
// della conversazione con FIM. Accetta solo richieste firmate da ElevenLabs.
//
// Variabili d'ambiente:
//   ELEVENLABS_WEBHOOK_SECRET   segreto HMAC del webhook (dato da ElevenLabs)
//   ELEVENLABS_AGENT_ID         solo le chiamate di questo agente vengono salvate

import { createHmac, timingSafeEqual } from "node:crypto";
import { salvaMemoria, salvaFatto, CATEGORIE } from "../lib/supabase.js";
import { trovaPersona, annota, TIPI } from "../lib/persone.js";
import { trovaAzienda } from "../lib/clienti.js";
import { hsPronto } from "../lib/hubspot.js";

// Smista nei cassetti giusti quello che l'analisi della chiamata ha trovato da archiviare.
// Formato atteso (campo da_archiviare): [{"dove":"cliente|persona|ricordo","chi":"...","categoria":"...","testo":"...","quando":"AAAA-MM-GG"}]
async function archivia(grezzo, rif) {
  let v;
  try { v = JSON.parse(String(grezzo || "").replace(/^```(json)?|```$/g, "").trim()); } catch { return []; }
  if (!Array.isArray(v)) return [];
  const fatti = [];
  for (const [i, x] of v.slice(0, 15).entries()) {
    const testo = String((x && x.testo) || "").trim().slice(0, 1000);
    if (!testo) continue;
    const dove = String(x.dove || "").toLowerCase(), chi = String(x.chi || "").trim();
    try {
      if (dove === "cliente" && chi && hsPronto()) {
        const a = await trovaAzienda(chi);
        const cat = CATEGORIE[x.categoria] ? x.categoria : "relazione";
        if (a.id) { await salvaFatto({ aziendaId: a.id, azienda: a.nome, categoria: cat, testo, scadenza: /^\d{4}-\d{2}-\d{2}$/.test(x.scadenza || "") ? x.scadenza : null }); fatti.push(`${a.nome}: ${testo}`); continue; }
      }
      if (dove === "persona" && chi) {
        const p = await trovaPersona(chi);
        if (p.persona) { await annota({ personaId: p.persona.id, tipo: TIPI[x.categoria] ? x.categoria : "episodio", testo, quando: x.quando }); fatti.push(`${p.persona.nome}: ${testo}`); continue; }
      }
      // non riconosciuto o ricordo generico: finisce nei ricordi, col soggetto davanti
      await salvaMemoria({ tipo: "fatto", contenuto: (chi ? chi + ": " : "") + testo, fonte: "chiamata", rif: rif ? rif + ":" + i : null });
      fatti.push((chi ? chi + ": " : "") + testo + " (nei ricordi)");
    } catch { /* un elemento non salvato non blocca gli altri */ }
  }
  return fatti;
}

function firmaValida(corpo, intestazione) {
  const segreto = (process.env.ELEVENLABS_WEBHOOK_SECRET || "").trim();
  if (!segreto || !intestazione) return false;
  const parti = Object.fromEntries(
    String(intestazione).split(",").map((p) => p.trim().split("=")).filter((p) => p.length === 2)
  );
  const t = Number(parti.t), v0 = parti.v0;
  if (!t || !v0) return false;
  if (Math.abs(Date.now() / 1000 - t) > 30 * 60) return false; // al massimo 30 minuti
  const atteso = createHmac("sha256", segreto).update(t + "." + corpo).digest("hex");
  const a = Buffer.from(v0), b = Buffer.from(atteso);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request) {
  const corpo = await request.text();
  if (!firmaValida(corpo, request.headers.get("elevenlabs-signature"))) {
    return new Response("firma non valida", { status: 401 });
  }

  let evento;
  try { evento = JSON.parse(corpo); } catch { return new Response("json non valido", { status: 400 }); }
  if (evento.type !== "post_call_transcription") return new Response("ignorato", { status: 200 });

  const d = evento.data || {};
  const agente = (process.env.ELEVENLABS_AGENT_ID || "").trim();
  if (agente && d.agent_id !== agente) return new Response("altro agente", { status: 200 });

  const riassunto = d.analysis && d.analysis.transcript_summary;
  const turni = Array.isArray(d.transcript) ? d.transcript.filter((x) => x.role === "user").length : 0;
  if (!riassunto || turni === 0) return new Response("niente da ricordare", { status: 200 });

  let riassuntoSalvato;
  try {
    riassuntoSalvato = await salvaMemoria({
      tipo: "riassunto",
      contenuto: "Chiamata con FIM: " + String(riassunto).slice(0, 1500),
      fonte: "chiamata",
      rif: d.conversation_id || null,
    });
  } catch (e) {
    // Un riassunto già salvato (stesso rif) vuol dire chiamata già elaborata: non archivio due volte
    if (String(e.message).includes("409") || String(e.message).includes("23505")) return new Response("già elaborata", { status: 200 });
    return new Response("errore memoria", { status: 500 });
  }
  const dc = (d.analysis && d.analysis.data_collection_results) || {};
  const grezzo = dc.da_archiviare && dc.da_archiviare.value;
  if (grezzo && riassuntoSalvato) {
    const fatti = await archivia(grezzo, d.conversation_id);
    if (fatti.length) {
      await salvaMemoria({ tipo: "promemoria", contenuto: "Archiviato in automatico dall'ultima chiamata (dillo al Capo a inizio della prossima, così può correggere): " + fatti.join(" | ").slice(0, 1500), fonte: "chiamata", rif: (d.conversation_id || "") + ":archivio" }).catch(() => {});
    }
  }
  return new Response("ok", { status: 200 });
}
