// Archivio Persone: schede (famiglia, amici, clienti, colleghi) ed episodi raccontati a voce.
// Privato: resta in Supabase, non viene copiato in HubSpot.
import { chiama, PROPRIETARIO } from "./supabase.js";

export const GRUPPI = { famiglia: "Famiglia", amici: "Amici", clienti: "Clienti", lavoro: "Lavoro", altro: "Altri" };
export const TIPI = { episodio: "Episodi", passione: "Passioni e gusti", info: "Da sapere", ricorrenza: "Ricorrenze" };
const P = () => "proprietario=eq." + encodeURIComponent(PROPRIETARIO);
const enc = encodeURIComponent;
const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

export function oggiRoma() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });
}
const it = (d) => { const [y, m, g] = String(d).slice(0, 10).split("-"); return `${g}/${m}/${y}`; };
const giornoMese = (md) => { const [m, g] = md.split("-"); return `${Number(g)} ${MESI[Number(m) - 1]}`; };

// Accetta 2026-05-03, 05-03, 3/5, 03/05/1990, "3 maggio" → { md: "05-03", anno }
export function leggiData(s) {
  const t = String(s || "").trim().toLowerCase();
  if (!t) return null;
  let m;
  if ((m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return ok(m[2], m[3], m[1]);
  if ((m = t.match(/^(\d{1,2})-(\d{1,2})$/))) return ok(m[1], m[2]);
  if ((m = t.match(/^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}))?$/))) return ok(m[2], m[1], m[3]);
  if ((m = t.match(/^(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?$/))) { const i = MESI.findIndex((x) => x.startsWith(m[2].slice(0, 3))); if (i >= 0) return ok(i + 1, m[1], m[3]); }
  return null;
  function ok(mm, gg, aa) {
    const a = Number(mm), b = Number(gg);
    if (!(a >= 1 && a <= 12 && b >= 1 && b <= 31)) return null;
    return { md: String(a).padStart(2, "0") + "-" + String(b).padStart(2, "0"), anno: aa ? Number(aa) : null };
  }
}

const pulisci = (s) => String(s || "").trim().toLowerCase().replace(/^(il |lo |la |l'|i |gli |le |mio |mia |miei |mie |nostro |nostra )+/g, "").trim();

export async function trovaPersona(chi) {
  const t = String(chi || "").trim();
  if (!t) return { errore: "manca il nome della persona" };
  if (/^\d+$/.test(t)) {
    const r = await chiama(`persone?id=eq.${Number(t)}&${P()}&attivo=eq.true`);
    return r && r[0] ? { persona: r[0] } : { errore: "persona non trovata" };
  }
  const q = pulisci(t).replace(/[,()*]/g, " ");
  const r = (await chiama(`persone?${P()}&attivo=eq.true&or=(nome.ilike.*${enc(q)}*,alias.ilike.*${enc(q)}*,relazione.ilike.${enc(q)})&limit=10`)) || [];
  if (!r.length) return { errore: `nessuna persona in archivio per "${t}": chiedi a Federico se crearla` };
  const esatta = r.find((p) => p.nome.toLowerCase() === q || p.relazione.toLowerCase() === q);
  if (esatta || r.length === 1) return { persona: esatta || r[0] };
  return { scelta: r.map((p) => `${p.nome}${p.relazione ? " (" + p.relazione + ")" : ""} [id ${p.id}]`) };
}

export async function nuovaPersona({ nome, gruppo, relazione, alias, compleanno, azienda, aziendaId }) {
  const n = String(nome || "").trim();
  if (!n) return { errore: "manca il nome" };
  const doppia = (await chiama(`persone?${P()}&attivo=eq.true&nome=ilike.${enc(n)}`)) || [];
  if (doppia.length) return { errore: `esiste già ${doppia[0].nome} [id ${doppia[0].id}]: usa aggiorna o annota` };
  const d = leggiData(compleanno);
  const riga = {
    proprietario: PROPRIETARIO, nome: n.slice(0, 120), alias: String(alias || "").slice(0, 200),
    gruppo: GRUPPI[gruppo] ? gruppo : "altro", relazione: String(relazione || "").slice(0, 80),
    azienda: azienda || null, azienda_id: aziendaId || null,
    compleanno: d ? d.md : null, anno_nascita: d ? d.anno : null,
  };
  const r = await chiama("persone", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(riga) });
  return { persona: r[0] };
}

export async function aggiornaPersona(id, b) {
  const c = {};
  for (const k of ["nome", "alias", "relazione", "azienda"]) if (b[k] != null && String(b[k]).trim()) c[k] = String(b[k]).trim();
  if (b.gruppo && GRUPPI[b.gruppo]) c.gruppo = b.gruppo;
  if (b.compleanno) { const d = leggiData(b.compleanno); if (!d) return { errore: "data del compleanno non capita" }; c.compleanno = d.md; if (d.anno) c.anno_nascita = d.anno; }
  if (b.aziendaId) c.azienda_id = String(b.aziendaId);
  if (!Object.keys(c).length) return { errore: "niente da aggiornare" };
  await chiama(`persone?id=eq.${Number(id)}&${P()}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(c) });
  return { ok: true };
}

export async function annota({ personaId, tipo, testo, quando, ricorrenza }) {
  const t = String(testo || "").trim();
  if (!t) return { errore: "manca il testo" };
  const ty = TIPI[tipo] ? tipo : "episodio";
  const r = ricorrenza ? leggiData(ricorrenza) : null;
  if (ty === "ricorrenza" && !r) return { errore: "per una ricorrenza serve la data (giorno e mese)" };
  const q = quando && /^\d{4}-\d{2}-\d{2}$/.test(quando) ? quando : oggiRoma();
  const v = await chiama("note_persone", {
    method: "POST", headers: { Prefer: "return=representation" },
    body: JSON.stringify({ proprietario: PROPRIETARIO, persona_id: Number(personaId), tipo: ty, testo: t.slice(0, 2000), quando: q, ricorrenza: r ? r.md : null }),
  });
  return { ok: true, id: v[0].id };
}

export async function disattivaNota(id) {
  await chiama(`note_persone?id=eq.${Number(id)}&${P()}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ attivo: false }) });
}

export async function notePersona(personaId, limite = 200) {
  return (await chiama(`note_persone?${P()}&persona_id=eq.${Number(personaId)}&attivo=eq.true&order=quando.desc,creato_il.desc&limit=${limite}`)) || [];
}

// Episodi filtrati: persona, parola, intervallo di date
export async function cercaNote({ personaId, testo, dal, al, limite = 25 }) {
  let q = `note_persone?select=id,tipo,testo,quando,persone(nome)&${P()}&attivo=eq.true&order=quando.desc&limit=${limite}`;
  if (personaId) q += `&persona_id=eq.${Number(personaId)}`;
  if (testo) q += `&testo=ilike.*${enc(String(testo).replace(/[,()*]/g, " "))}*`;
  if (dal && /^\d{4}-\d{2}-\d{2}$/.test(dal)) q += `&quando=gte.${dal}`;
  if (al && /^\d{4}-\d{2}-\d{2}$/.test(al)) q += `&quando=lte.${al}`;
  return (await chiama(q)) || [];
}

function giorniA(md, oggi) {
  const [y] = oggi.split("-").map(Number);
  const base = Date.UTC(...oggi.split("-").map((v, i) => (i === 1 ? Number(v) - 1 : Number(v))));
  for (const a of [y, y + 1]) {
    const [m, g] = md.split("-").map(Number);
    const d = Date.UTC(a, m - 1, g);
    if (d >= base) return { giorni: Math.round((d - base) / 864e5), anno: a };
  }
  return { giorni: 999, anno: y };
}

// Compleanni e ricorrenze nei prossimi N giorni
export async function ricorrenzeVicine(giorni = 30) {
  const oggi = oggiRoma();
  const [pp, nn] = await Promise.all([
    chiama(`persone?select=id,nome,relazione,compleanno,anno_nascita&${P()}&attivo=eq.true&compleanno=not.is.null`),
    chiama(`note_persone?select=id,testo,ricorrenza,persone(nome)&${P()}&attivo=eq.true&tipo=eq.ricorrenza`),
  ]);
  const v = [];
  for (const p of pp || []) {
    const g = giorniA(p.compleanno, oggi);
    if (g.giorni <= giorni) v.push({ giorni: g.giorni, md: p.compleanno, testo: `compleanno di ${p.nome}${p.relazione ? " (" + p.relazione + ")" : ""}${p.anno_nascita ? ", compie " + (g.anno - p.anno_nascita) + " anni" : ""}`, personaId: p.id });
  }
  for (const n of nn || []) {
    const g = giorniA(n.ricorrenza, oggi);
    if (g.giorni <= giorni) v.push({ giorni: g.giorni, md: n.ricorrenza, testo: `${n.testo}${n.persone ? " (" + n.persone.nome + ")" : ""}` });
  }
  return v.sort((a, b) => a.giorni - b.giorni);
}

export function formattaRicorrenze(v) {
  return v.map((r) => `${r.giorni === 0 ? "OGGI" : r.giorni === 1 ? "domani" : "tra " + r.giorni + " giorni"} (${giornoMese(r.md)}): ${r.testo}`).join("\n");
}

export async function schedaPersona(id) {
  const r = await chiama(`persone?id=eq.${Number(id)}&${P()}`);
  const p = r && r[0];
  if (!p) throw new Error("persona non trovata");
  const note = await notePersona(p.id);
  const an = [
    p.relazione ? "Chi è · " + p.relazione : null,
    "Gruppo · " + GRUPPI[p.gruppo],
    p.compleanno ? "Compleanno · " + giornoMese(p.compleanno) + (p.anno_nascita ? " " + p.anno_nascita : "") : "Compleanno · non ancora detto",
    p.azienda ? "Studio · " + p.azienda : null,
    p.alias ? "Chiamato anche · " + p.alias : null,
  ].filter(Boolean);
  const rami = Object.entries(TIPI).map(([k, lab]) => {
    const l = note.filter((n) => n.tipo === k);
    return {
      lab, tipo: k,
      desc: l.length ? `${l.length} ${l.length === 1 ? "voce" : "voci"}` : "Ancora niente: raccontamelo a voce.",
      lista: l.map((n) => k === "ricorrenza" ? `${giornoMese(n.ricorrenza)} · ${n.testo}` : k === "episodio" ? `${it(n.quando)} · ${n.testo}` : n.testo),
    };
  });
  return { id: p.id, nome: p.nome, sottotitolo: [p.relazione, GRUPPI[p.gruppo]].filter(Boolean).join(" · "), anagrafica: an, rami };
}

export function schedaPerVoce(s) {
  return [s.nome + (s.sottotitolo ? " — " + s.sottotitolo : ""), ...s.anagrafica, ...s.rami.map((r) => r.lab.toUpperCase() + ": " + (r.lista.length ? r.lista.slice(0, 12).join(" | ") : "niente"))].join("\n");
}

export async function gruppiPersone() {
  const [pp, ric] = await Promise.all([
    chiama(`persone?select=id,nome,relazione,gruppo,azienda&${P()}&attivo=eq.true&order=nome.asc&limit=1000`),
    ricorrenzeVicine(30),
  ]);
  const g = Object.entries(GRUPPI).map(([k, nome]) => {
    const l = (pp || []).filter((p) => p.gruppo === k);
    return { nome, chiave: k, totale: l.length, desc: `${l.length} ${l.length === 1 ? "persona" : "persone"}`, lista: l.map((p) => ({ n: p.nome, sub: [p.relazione, p.azienda].filter(Boolean).join(" · ") || GRUPPI[p.gruppo], id: p.id })) };
  }).filter((x) => x.totale || x.chiave !== "altro");
  return { gruppi: g, ricorrenze: ric.map((r) => (r.giorni === 0 ? "Oggi" : r.giorni === 1 ? "Domani" : "Tra " + r.giorni + " giorni") + " · " + giornoMese(r.md) + " · " + r.testo) };
}
