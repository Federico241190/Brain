// Memoria attiva di FIM:
//  - cercaOvunque: una ricerca su ricordi, dossier clienti e archivio persone insieme,
//    per radici di parola (riunione/riunioni, gestionale/gestionali) e ordinata per pertinenza;
//  - preparaIncontro / promemoriaAppuntamenti: prima di un appuntamento riconosce chi incontri
//    e riassume cosa vi siete detti, gli impegni aperti e le persone coinvolte.
import { chiama, PROPRIETARIO } from "./supabase.js";
import { hs, hsPronto } from "./hubspot.js";
import { eventi, giornoLocale, msPronto } from "./microsoft.js";

const P = () => "proprietario=eq." + encodeURIComponent(PROPRIETARIO);
const enc = encodeURIComponent;
const it = (d) => String(d || "").slice(0, 10).split("-").reverse().join("/");
const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const quando = (d) => { const [y, m, g] = String(d).slice(0, 10).split("-").map(Number); return `${g} ${MESI[m - 1]} ${y}`; };

const VUOTE = new Set(("il lo la i gli le un una uno di del della dello dei degli delle da dal dalla con per tra fra su sul sulla in nel nella e ed o a al alla che chi cosa come quando dove mi ti si ci vi ne non piu più anche gia già sono era ho hai ha abbiamo avete hanno mio mia miei mie tuo tua suo sua nostro nostra questo questa quello quella detto detta dette detti ero eri eravamo sei siamo parlato parlare cosa cose fatto stato stata").split(" "));
// parole dei titoli d'agenda che non identificano nessuno
const GENERICHE = new Set(("teamsystem team system ts normo ai demo call riunione microsoft teams update attivita attività punto promemoria situazione aggiornamento incontro appuntamento meeting webinar studio studi associati associato associata professionale professionali commercialista commercialisti dottore dott rag srl sas snc spa stp edition rete agenti scaduta mail fattura scadenza online milano consulting").split(" "));

export function radici(testo, escludi = VUOTE) {
  const v = String(testo || "").toLowerCase().normalize("NFC").split(/[^a-zà-öø-ÿ0-9]+/i).filter((w) => w.length >= 3 && !escludi.has(w));
  return [...new Set(v.map((w) => (w.length > 6 ? w.slice(0, w.length - 2) : w.length > 4 ? w.slice(0, w.length - 1) : w)))].slice(0, 8);
}
const orIlike = (col, rr) => rr.map((r) => `${col}.ilike.*${enc(r)}*`).join(",");
const punteggio = (testo, rr) => { const t = String(testo || "").toLowerCase(); return rr.filter((r) => t.includes(r)).length; };

// Una ricerca su tutti gli archivi
export async function cercaOvunque(testo, limite = 12) {
  const rr = radici(testo);
  if (!rr.length) return [];
  const [mem, fat, not, per, riu] = await Promise.all([
    chiama(`memorie?select=id,tipo,contenuto,creato_il&${P()}&attiva=is.true&or=(${orIlike("contenuto", rr)})&order=creato_il.desc&limit=60`).catch(() => []),
    chiama(`fatti_clienti?select=id,azienda,categoria,testo,scadenza,stato,creato_il&${P()}&attivo=eq.true&or=(${orIlike("testo", rr)},${orIlike("azienda", rr)})&order=creato_il.desc&limit=60`).catch(() => []),
    chiama(`note_persone?select=id,tipo,testo,quando,persone(nome)&${P()}&attivo=eq.true&or=(${orIlike("testo", rr)})&order=quando.desc&limit=60`).catch(() => []),
    chiama(`persone?select=id,nome,relazione&${P()}&attivo=eq.true&or=(${orIlike("nome", rr)},${orIlike("alias", rr)},${orIlike("relazione", rr)})&limit=5`).catch(() => []),
    chiama(`riunioni?select=id,titolo,azienda,iniziata,testo_sintesi&${P()}&attivo=eq.true&stato=eq.pronta&or=(${orIlike("testo_sintesi", rr)},${orIlike("titolo", rr)},${orIlike("azienda", rr)})&order=iniziata.desc&limit=20`).catch(() => []),
  ]);
  // se la ricerca nomina una persona, porta dentro anche le sue note
  let notePers = [];
  if ((per || []).length) {
    notePers = (await chiama(`note_persone?select=id,tipo,testo,quando,persone(nome)&${P()}&attivo=eq.true&persona_id=in.(${per.map((p) => p.id).join(",")})&order=quando.desc&limit=30`).catch(() => [])) || [];
  }
  const v = [];
  for (const m of mem || []) v.push({ fonte: "ricordo", data: m.creato_il, testo: m.contenuto, s: punteggio(m.contenuto, rr), id: "memoria " + m.id });
  for (const f of fat || []) v.push({ fonte: "cliente " + f.azienda, data: f.creato_il, testo: f.testo + (f.categoria === "impegni" ? ` (impegno${f.scadenza ? " entro il " + it(f.scadenza) : ""}, ${f.stato})` : ""), s: punteggio(f.testo + " " + f.azienda, rr) });
  for (const r of riu || []) v.push({ fonte: "riunione «" + r.titolo + "»", data: r.iniziata, testo: String(r.testo_sintesi || "").slice(0, 600), s: punteggio(r.testo_sintesi + " " + r.titolo + " " + (r.azienda || ""), rr) + 1, id: "riunione " + r.id });
  const visti = new Set();
  for (const n of [...(not || []), ...notePers]) {
    if (visti.has(n.id)) continue; visti.add(n.id);
    const nome = n.persone ? n.persone.nome : "";
    v.push({ fonte: "persona " + nome, data: n.quando, testo: n.testo, s: punteggio(n.testo + " " + nome, rr) + (notePers.includes(n) ? 1 : 0), id: "nota " + n.id });
  }
  return v.sort((a, b) => b.s - a.s || (a.data < b.data ? 1 : -1)).slice(0, limite);
}

export function formattaRisultati(v) {
  return v.map((x) => `- ${quando(x.data)} · ${x.fonte}: ${x.testo}`).join("\n");
}

// ---- chi incontro? ----
function pezzi(titolo) {
  return String(titolo || "").split(/\s+[-–]\s+|[_():/|,]+|\bdi\b/i).map((s) => s.trim()).filter(Boolean)
    .map((s) => ({ testo: s, rr: radici(s, new Set([...VUOTE, ...GENERICHE])) })).filter((p) => p.rr.length);
}

async function aziendaDa(pezzo) {
  if (!hsPronto()) return null;
  const q = pezzo.testo.split(/\s+/).filter((w) => !GENERICHE.has(w.toLowerCase())).join(" ");
  if (q.length < 3) return null;
  const [c, k] = await Promise.all([
    hs("POST", "/crm/v3/objects/companies/search", { query: q.slice(0, 80), properties: ["name", "city", "lifecyclestage"], limit: 3 }).catch(() => ({ results: [] })),
    hs("POST", "/crm/v3/objects/contacts/search", { query: q.slice(0, 80), properties: ["firstname", "lastname", "associatedcompanyid", "jobtitle"], limit: 3 }).catch(() => ({ results: [] })),
  ]);
  const buona = (nome) => pezzo.rr.some((r) => String(nome || "").toLowerCase().includes(r));
  const az = (c.results || []).filter((x) => !/^fn enterprise/i.test(x.properties.name || "")).find((x) => buona(x.properties.name));
  const ct = (k.results || []).find((x) => buona([x.properties.firstname, x.properties.lastname].join(" ")));
  if (az) return { id: az.id, nome: az.properties.name, contatto: ct ? [ct.properties.firstname, ct.properties.lastname].filter(Boolean).join(" ") : "" };
  if (ct && ct.properties.associatedcompanyid) {
    const a = await hs("GET", `/crm/v3/objects/companies/${ct.properties.associatedcompanyid}?properties=name`).catch(() => null);
    if (a) return { id: a.id, nome: a.properties.name, contatto: [ct.properties.firstname, ct.properties.lastname].filter(Boolean).join(" ") };
  }
  return null;
}

// Cosa ricordare prima di un incontro: titolo (e luogo) dell'appuntamento
export async function preparaIncontro(titolo, luogo = "") {
  const pp = pezzi(titolo + (luogo && !/^https?:/i.test(luogo) ? " - " + luogo : ""));
  if (!pp.length) return null;
  const tutte = [...new Set(pp.flatMap((p) => p.rr))];
  const [aziende, pers] = await Promise.all([
    Promise.all(pp.slice(0, 3).map(aziendaDa)),
    chiama(`persone?select=id,nome,relazione,azienda_id&${P()}&attivo=eq.true&or=(${orIlike("nome", tutte)},${orIlike("alias", tutte)})&limit=6`).catch(() => []),
  ]);
  const az = aziende.find(Boolean);
  // persone: tengo solo quelle il cui nome compare davvero nel titolo, o legate all'azienda
  const persone = (pers || []).filter((p) => radici(p.nome).some((r) => tutte.includes(r)) || (az && p.azienda_id === az.id));
  const [fatti, note] = await Promise.all([
    az ? chiama(`fatti_clienti?select=categoria,testo,scadenza,stato,creato_il&${P()}&attivo=eq.true&azienda_id=eq.${enc(az.id)}&order=creato_il.desc&limit=40`).catch(() => []) : [],
    persone.length ? chiama(`note_persone?select=tipo,testo,quando,persone(nome)&${P()}&attivo=eq.true&persona_id=in.(${persone.map((p) => p.id).join(",")})&order=quando.desc&limit=12`).catch(() => []) : [],
  ]);
  const righe = [];
  if (az) {
    righe.push(`Cliente: ${az.nome}${az.contatto ? " (contatto " + az.contatto + ")" : ""}.`);
    const imp = (fatti || []).filter((f) => f.categoria === "impegni" && f.stato === "aperto");
    const altri = (fatti || []).filter((f) => f.categoria !== "impegni").slice(0, 6);
    if (altri.length) righe.push("Cosa ti aveva detto: " + altri.map((f) => `${f.testo} (${quando(f.creato_il)})`).join("; ") + ".");
    if (imp.length) righe.push("Impegni aperti: " + imp.map((f) => f.testo + (f.scadenza ? " entro il " + it(f.scadenza) : "")).join("; ") + ".");
  }
  if (az) {
    const ru = (await chiama(`riunioni?select=titolo,iniziata,testo_sintesi&${P()}&attivo=eq.true&stato=eq.pronta&azienda_id=eq.${enc(az.id)}&order=iniziata.desc&limit=1`).catch(() => [])) || [];
    if (ru[0]) righe.push(`Ultima riunione registrata (${quando(ru[0].iniziata)}): ${String(ru[0].testo_sintesi || "").slice(0, 500)}.`);
  }
  for (const p of persone) {
    const n = (note || []).filter((x) => x.persone && x.persone.nome === p.nome).slice(0, 4);
    if (n.length) righe.push(`${p.nome}${p.relazione ? " (" + p.relazione + ")" : ""}: ` + n.map((x) => `${x.testo} (${quando(x.quando)})`).join("; ") + ".");
  }
  // ricordi generici che lo nominano
  const chiavi = [...new Set([...(az ? radici(az.nome + " " + az.contatto, new Set([...VUOTE, ...GENERICHE])) : []), ...persone.flatMap((p) => radici(p.nome)), ...tutte])].filter((r) => r.length >= 5).slice(0, 6);
  const minimo = Math.min(2, chiavi.length);
  const mem = chiavi.length ? ((await chiama(`memorie?select=contenuto,creato_il&${P()}&attiva=is.true&or=(${orIlike("contenuto", chiavi)})&order=creato_il.desc&limit=20`).catch(() => [])) || []).filter((m) => punteggio(m.contenuto, chiavi) >= minimo).slice(0, 3) : [];
  if (mem.length) righe.push("Dai ricordi: " + mem.map((m) => `${m.contenuto.slice(0, 220)} (${quando(m.creato_il)})`).join("; ") + ".");
  if (!az && !persone.length) return null;
  if (righe.length === (az ? 1 : 0)) righe.push("Nessuna informazione raccontata finora su questo incontro.");
  return righe.join(" ");
}

const timeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);

// Per l'apertura della chiamata: appuntamenti da oggi a domani con quello che vale la pena ricordare
export async function promemoriaAppuntamenti() {
  if (!msPronto()) return "";
  const ev = await timeout(eventi(giornoLocale(0), giornoLocale(2)).catch(() => []), 2500);
  if (!ev) return "";
  const utili = ev.filter((e) => !e.tuttoIlGiorno && !/^(promemoria|scaduta)/i.test(e.titolo)).slice(0, 8);
  const r = await Promise.all(utili.map((e) => timeout(preparaIncontro(e.titolo, e.luogo).catch(() => null), 3500)));
  return utili.map((e, i) => (r[i] && !r[i].includes("Nessuna informazione raccontata") ? `- ${e.inizio.slice(0, 10) === giornoLocale(0).slice(0, 10) ? "oggi" : "domani"} ${e.inizio.slice(11, 16)} «${e.titolo.trim()}»: ${r[i]}` : null)).filter(Boolean).join("\n");
}

// Impegni presi con i clienti che scadono entro N giorni (o già scaduti)
export async function impegniInScadenza(giorni = 7) {
  const lim = new Date(Date.now() + giorni * 864e5).toISOString().slice(0, 10);
  const v = (await chiama(`fatti_clienti?select=azienda,testo,scadenza&${P()}&attivo=eq.true&categoria=eq.impegni&stato=eq.aperto&scadenza=lte.${lim}&order=scadenza.asc&limit=15`).catch(() => [])) || [];
  return v.map((f) => `- ${f.azienda}: ${f.testo} (entro il ${it(f.scadenza)})`).join("\n");
}
