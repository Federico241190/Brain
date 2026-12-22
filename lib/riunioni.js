// Modalità Ascolto: la pagina registra la riunione a pezzi di circa un minuto,
// ElevenLabs Scribe li trascrive distinguendo chi parla, a fine riunione Claude
// ne fa sintesi, mappa concettuale e fatti per il dossier del cliente.
//
// Variabili d'ambiente: ELEVENLABS_API_KEY, ANTHROPIC_API_KEY
import { chiama, PROPRIETARIO, salvaMemoria, salvaFatto, CATEGORIE } from "./supabase.js";
import { trovaAzienda } from "./clienti.js";
import { hsPronto } from "./hubspot.js";

const P = () => "proprietario=eq." + encodeURIComponent(PROPRIETARIO);
export const MODELLO = (process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5").trim();
export const claudePronto = () => !!(process.env.ANTHROPIC_API_KEY || "").trim();
const FINE = /\bfi[mn]\b[\s,.!]*(?:fine|termina|chiudi|stop|basta)[\s,.!]*(?:l'?\s*)?(?:ascolto|riunione|registrazione)/i;

export async function nuovaRiunione(titolo = "") {
  const r = await chiama("riunioni", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ proprietario: PROPRIETARIO, titolo: String(titolo).slice(0, 160) }) });
  return r[0];
}

// Trascrive un pezzo di audio (base64) con Scribe; restituisce righe "Voce N: ..."
export async function trascrivi(base64, mime = "audio/webm") {
  const key = (process.env.ELEVENLABS_API_KEY || "").trim();
  const buf = Buffer.from(base64, "base64");
  if (buf.length < 2000) return "";
  const fd = new FormData();
  fd.append("model_id", "scribe_v2");
  fd.append("language_code", "ita");
  fd.append("diarize", "true");
  fd.append("tag_audio_events", "false");
  fd.append("file", new Blob([buf], { type: mime }), "pezzo." + (mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm"));
  const r = await fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": key }, body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Scribe " + r.status + ": " + JSON.stringify(j.detail || j).slice(0, 160));
  const parole = j.words || [];
  if (!parole.length) return String(j.text || "").trim();
  // raggruppo per voce
  const righe = [];
  let voce = null, testo = "";
  for (const w of parole) {
    if (w.type === "audio_event") continue;
    const s = w.speaker_id || "speaker_0";
    if (s !== voce && w.type === "word") { if (testo.trim()) righe.push(`${nomeVoce(voce)}: ${testo.trim()}`); voce = s; testo = ""; }
    testo += w.text;
  }
  if (testo.trim()) righe.push(`${nomeVoce(voce)}: ${testo.trim()}`);
  return righe.join("\n");
}
const nomeVoce = (s) => "Voce " + (Number(String(s || "").replace(/\D/g, "")) + 1 || 1);

export async function salvaPezzo(id, n, testo) {
  await chiama("riunioni_pezzi?on_conflict=riunione_id,n", {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ proprietario: PROPRIETARIO, riunione_id: Number(id), n: Number(n), testo }),
  });
  return { fine: FINE.test(testo) };
}

export async function riunione(id) {
  const r = await chiama(`riunioni?id=eq.${Number(id)}&${P()}`);
  return r && r[0];
}

export async function trascrizione(id) {
  const v = (await chiama(`riunioni_pezzi?select=n,testo&${P()}&riunione_id=eq.${Number(id)}&order=n.asc`)) || [];
  return v.map((p) => p.testo).filter(Boolean).join("\n").replace(FINE, "").trim();
}

export async function elencoRiunioni(limite = 15) {
  return (await chiama(`riunioni?select=id,titolo,azienda,iniziata,finita,stato&${P()}&attivo=eq.true&order=iniziata.desc&limit=${limite}`)) || [];
}

const aggiorna = (id, campi) => chiama(`riunioni?id=eq.${Number(id)}&${P()}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(campi) });

async function claude(sistema, utente, maxTokens = 4000) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": (process.env.ANTHROPIC_API_KEY || "").trim(), "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODELLO, max_tokens: maxTokens, system: sistema, messages: [{ role: "user", content: utente }] }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Claude " + r.status + ": " + ((j.error && j.error.message) || "").slice(0, 160));
  return (j.content || []).map((c) => c.text || "").join("");
}

const ISTRUZIONI = `Sei l'archivista di FIM, l'assistente di Federico Negrini (FN Enterprise, agenzia commerciale TeamSystem/Euroconference che vende software a commercialisti e consulenti del lavoro).
Ricevi la trascrizione automatica di una riunione: le voci sono etichettate "Voce 1", "Voce 2"... in ogni pezzo di un minuto, quindi la stessa persona può cambiare numero tra un pezzo e l'altro; deduci chi è Federico e chi sono gli altri dal contesto. La trascrizione può contenere errori di riconoscimento: correggi i nomi solo se evidenti.
Rispondi SOLO con un oggetto JSON valido, senza testo attorno, con questa forma:
{
 "titolo": "titolo breve della riunione (es. 'Studio Rossi - demo TS Studio')",
 "cliente": "nome dello studio o azienda incontrata, o stringa vuota se non è un cliente",
 "partecipanti": ["nomi o ruoli di chi ha parlato"],
 "sintesi": "3-5 frasi che raccontano la riunione",
 "punti_chiave": ["..."],
 "decisioni": ["..."],
 "azioni": [{"cosa": "...", "chi": "nome se detto, altrimenti vuoto", "entro": "AAAA-MM-GG se detto, altrimenti vuoto"}],
 "domande_aperte": ["..."],
 "mappa": [{"tema": "nome breve del tema", "punti": ["..."]}],
 "fatti_cliente": [{"categoria": "studio|esigenze|relazione|impegni", "testo": "...", "scadenza": "AAAA-MM-GG o vuoto"}]
}
Regole: frasi brevi e concrete in italiano; date assolute; la mappa ha da 3 a 7 temi; non inventare nulla che non sia nella trascrizione; non riportare dati sanitari né giudizi offensivi; fatti_cliente solo se c'è un cliente, con le informazioni utili da ricordare la prossima volta.`;

function leggiJson(t) {
  const s = String(t || "").replace(/^[^{]*/, "").replace(/[^}]*$/, "");
  return JSON.parse(s);
}

export function sintesiInTesto(s) {
  const l = (x) => (x || []).filter(Boolean);
  return [
    s.sintesi,
    l(s.punti_chiave).length ? "Punti chiave: " + l(s.punti_chiave).join("; ") : "",
    l(s.decisioni).length ? "Decisioni: " + l(s.decisioni).join("; ") : "",
    l(s.azioni).length ? "Azioni: " + l(s.azioni).map((a) => a.cosa + (a.chi ? " (" + a.chi + ")" : "") + (a.entro ? " entro il " + a.entro : "")).join("; ") : "",
    l(s.domande_aperte).length ? "Domande aperte: " + l(s.domande_aperte).join("; ") : "",
  ].filter(Boolean).join(". ");
}

// Chiude la riunione: sintesi, mappa, archivio nei cassetti giusti
export async function chiudiRiunione(id, { clienteIndicato } = {}) {
  const r = await riunione(id);
  if (!r) throw new Error("riunione non trovata");
  if (r.stato === "pronta") return r;
  await aggiorna(id, { stato: "elaborazione", finita: r.finita || new Date().toISOString() });
  const testo = await trascrizione(id);
  if (testo.length < 40) { await aggiorna(id, { stato: "errore", errore: "trascrizione vuota: il microfono non ha sentito la riunione" }); throw new Error("trascrizione vuota"); }
  if (!claudePronto()) { await aggiorna(id, { stato: "errore", errore: "manca ANTHROPIC_API_KEY su Vercel: la trascrizione è salvata, la sintesi si fa appena c'è la chiave" }); throw new Error("manca la chiave di Claude"); }
  try {
    const giorno = new Date(r.iniziata).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Rome" });
    const s = leggiJson(await claude(ISTRUZIONI, `Riunione di ${giorno}${r.titolo ? ", titolo indicato: " + r.titolo : ""}${clienteIndicato ? ", cliente indicato: " + clienteIndicato : ""}.\n\nTRASCRIZIONE:\n${testo.slice(0, 180000)}`));
    // cliente in HubSpot
    let az = null;
    const nomeCli = clienteIndicato || s.cliente;
    if (nomeCli && hsPronto()) { try { const a = await trovaAzienda(nomeCli); if (a.id) az = { id: a.id, nome: a.nome }; } catch {} }
    const titolo = r.titolo || s.titolo || "Riunione";
    const testoSintesi = sintesiInTesto(s);
    await aggiorna(id, { stato: "pronta", titolo, sintesi: s, testo_sintesi: testoSintesi, azienda_id: az ? az.id : null, azienda: az ? az.nome : (s.cliente || null), errore: null });
    // memoria e dossier
    const quando = new Date(r.iniziata).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Rome" });
    await salvaMemoria({ tipo: "riassunto", contenuto: `Riunione del ${quando} «${titolo}»${az ? " con " + az.nome : ""}: ${testoSintesi}`.slice(0, 2000), fonte: "ascolto", rif: "riunione:" + id }).catch(() => {});
    if (az) {
      for (const f of (s.fatti_cliente || []).slice(0, 12)) {
        if (!f || !f.testo || !CATEGORIE[f.categoria]) continue;
        await salvaFatto({ aziendaId: az.id, azienda: az.nome, categoria: f.categoria, testo: f.testo + ` (riunione del ${quando})`, scadenza: /^\d{4}-\d{2}-\d{2}$/.test(f.scadenza || "") ? f.scadenza : null }).catch(() => {});
      }
    }
    return { ...r, stato: "pronta", titolo, sintesi: s, azienda: az ? az.nome : s.cliente };
  } catch (e) {
    await aggiorna(id, { stato: "errore", errore: String(e.message || e).slice(0, 300) });
    throw e;
  }
}

// Per il cervello: la riunione come rete di nodi
export function riunioneInRami(r) {
  const s = r.sintesi || {};
  const l = (x) => (x || []).filter(Boolean);
  const quando = new Date(r.iniziata).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Rome" });
  const rami = [{ lab: "Sintesi", desc: [quando, r.azienda].filter(Boolean).join(" · "), lista: [s.sintesi || "", ...(l(s.partecipanti).length ? ["Partecipanti: " + l(s.partecipanti).join(", ")] : [])].filter(Boolean) }];
  for (const t of l(s.mappa)) rami.push({ lab: t.tema, desc: "Tema della riunione", lista: l(t.punti) });
  if (l(s.decisioni).length) rami.push({ lab: "Decisioni", desc: l(s.decisioni).length + " decisioni", lista: l(s.decisioni) });
  if (l(s.azioni).length) rami.push({ lab: "Cose da fare", desc: "Owner e scadenza da confermare con FIM", lista: l(s.azioni).map((a) => a.cosa + (a.chi ? " · " + a.chi : "") + (a.entro ? " · entro il " + a.entro.split("-").reverse().join("/") : "")) });
  if (l(s.domande_aperte).length) rami.push({ lab: "Domande aperte", desc: "Da chiarire", lista: l(s.domande_aperte) });
  return { id: r.id, nome: r.titolo || "Riunione", stato: r.stato, errore: r.errore, rami };
}
