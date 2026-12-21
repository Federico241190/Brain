// Webhook di ElevenLabs a fine chiamata: salva in memoria il riassunto
// della conversazione con FIM. Accetta solo richieste firmate da ElevenLabs.
//
// Variabili d'ambiente:
//   ELEVENLABS_WEBHOOK_SECRET   segreto HMAC del webhook (dato da ElevenLabs)
//   ELEVENLABS_AGENT_ID         solo le chiamate di questo agente vengono salvate

import { createHmac, timingSafeEqual } from "node:crypto";
import { salvaMemoria } from "../lib/supabase.js";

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

  try {
    await salvaMemoria({
      tipo: "riassunto",
      contenuto: "Chiamata con FIM: " + String(riassunto).slice(0, 1500),
      fonte: "chiamata",
      rif: d.conversation_id || null,
    });
  } catch (e) {
    // Un riassunto già salvato (stesso rif) non è un errore
    if (!String(e.message).includes("409") && !String(e.message).includes("23505")) {
      return new Response("errore memoria", { status: 500 });
    }
  }
  return new Response("ok", { status: 200 });
}
