// Dossier clienti: HubSpot + informazioni dette a voce (Supabase).
import { hs, cercaAziende, schedaAzienda, creaNota, OWNER } from "./hubspot.js";
import { locale } from "./microsoft.js";
import { salvaFatto, fattiCliente, impegniAperti, CATEGORIE } from "./supabase.js";
import { TEAM } from "./numeri.js";

const euro = (n) => (n == null || n === "" || isNaN(n) ? "" : Math.round(Number(n)).toLocaleString("it-IT") + " €");
const data = (iso) => (iso ? locale(new Date(iso)).slice(0, 10) : "");
const it = (iso) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const PROP = ["name", "city", "provincia", "lifecyclestage", "hubspot_owner_id", "total_revenue", "hs_total_deal_value", "be_leader", "notes_last_updated", "hs_last_sales_activity_timestamp"];
const FASE = { lead: "Lead", "5363459292": "Potenziale", opportunity: "Opportunità", customer: "Cliente", other: "Altro" };
const ATTIVI = ["31380290", "31920553", "31920559", "40241233"];

async function hsr(...a) { // con un nuovo tentativo se HubSpot rallenta
  for (let i = 0; ; i++) {
    try { return await hs(...a); } catch (e) { if (i < 2 && /429/.test(String(e.message))) { await new Promise((r) => setTimeout(r, 700 * (i + 1))); continue; } throw e; }
  }
}
async function cercaComp(filtri, ordine, limite = 16) {
  const j = await hsr("POST", "/crm/v3/objects/companies/search", {
    filterGroups: filtri.length ? [{ filters: filtri }] : [], properties: PROP, limit: limite,
    sorts: ordine ? [{ propertyName: ordine, direction: "DESCENDING" }] : undefined,
  });
  return { totale: j.total ?? (j.results || []).length, lista: (j.results || []).filter((c) => !/^fn enterprise/i.test(c.properties?.name || "")).map(voce) };
}
function voce(c) {
  const p = c.properties || {};
  const sub = [p.city || (p.provincia || "").replace(/ \(.*\)$/, ""), FASE[p.lifecyclestage] || "", p.total_revenue ? euro(p.total_revenue) : ""].filter(Boolean).join(" · ");
  return { id: String(c.id), n: p.name || "Senza nome", sub };
}

// ---- gruppi per il cervello ----
export async function gruppiClienti(dim) {
  if (dim === "situazione") {
    const [lead, tratt, best, bl] = await Promise.all([
      cercaComp([{ propertyName: "lifecyclestage", operator: "IN", values: ["lead", "5363459292"] }], "notes_last_updated"),
      cercaComp([{ propertyName: "hs_total_deal_value", operator: "GT", value: "0" }], "hs_total_deal_value"),
      cercaComp([{ propertyName: "lifecyclestage", operator: "EQ", value: "customer" }, { propertyName: "total_revenue", operator: "GT", value: "0" }], "total_revenue"),
      cercaComp([{ propertyName: "be_leader", operator: "EQ", value: "Sì" }], "notes_last_updated"),
    ]);
    const dis = await aRischio();
    return [
      { nome: "In trattativa", desc: "Aziende con trattative aperte, dalle più grandi.", ...tratt },
      { nome: "Best", desc: "I clienti con il fatturato vinto più alto.", ...best },
      { nome: "A rischio disdetta", desc: "Clienti con disdette registrate, dalle più pesanti.", ...dis },
      { nome: "Be Leader", desc: "Studi nel programma Be Leader.", ...bl },
      { nome: "Lead", desc: "Lead e potenziali, dagli ultimi contattati.", ...lead },
    ];
  }
  if (dim === "responsabile") {
    const r = [];
    for (const id of ATTIVI) r.push({ nome: TEAM[id], desc: "Aziende assegnate a " + TEAM[id] + ", dalle ultime movimentate.", ...(await cercaComp([{ propertyName: "hubspot_owner_id", operator: "EQ", value: id }], "notes_last_updated")) });
    return r;
  }
  if (dim === "zona") {
    const conti = {};
    let after;
    for (let pag = 0; pag < 4; pag++) {
      const j = await hsr("POST", "/crm/v3/objects/companies/search", { filterGroups: [{ filters: [{ propertyName: "provincia", operator: "HAS_PROPERTY" }] }], properties: ["provincia"], limit: 200, after });
      for (const c of j.results || []) { const p = c.properties.provincia; if (p) conti[p] = (conti[p] || 0) + 1; }
      after = j.paging && j.paging.next && j.paging.next.after;
      if (!after) break;
    }
    const top = Object.entries(conti).sort((a, b) => b[1] - a[1]).slice(0, 8).map((x) => x[0]);
    const r = [];
    for (const p of top) r.push({ nome: p.replace(/ \(.*\)$/, ""), desc: "Aziende in provincia di " + p + ".", ...(await cercaComp([{ propertyName: "provincia", operator: "EQ", value: p }], "notes_last_updated")) });
    return r;
  }
  if (dim === "recenti") {
    const g = await cercaComp([{ propertyName: "hs_last_sales_activity_timestamp", operator: "HAS_PROPERTY" }], "hs_last_sales_activity_timestamp", 18);
    return [{ nome: "Ultimi movimenti", desc: "Le aziende con l'attività commerciale più recente.", ...g }];
  }
  return [];
}

async function aRischio() {
  const j = await hsr("POST", "/crm/v3/objects/deals/search", {
    filterGroups: [{ filters: [{ propertyName: "totale_disdette", operator: "GT", value: "0" }] }],
    properties: ["totale_disdette"], sorts: [{ propertyName: "totale_disdette", direction: "DESCENDING" }], limit: 60,
  });
  const deal = j.results || [];
  if (!deal.length) return { totale: 0, lista: [] };
  const a = await hsr("POST", "/crm/v4/associations/deals/companies/batch/read", { inputs: deal.map((d) => ({ id: d.id })) });
  const importo = {}, ordine = [];
  for (const r of a.results || []) {
    const dd = deal.find((d) => String(d.id) === String(r.from.id));
    for (const t of r.to || []) { const id = String(t.toObjectId); if (!(id in importo)) ordine.push(id); importo[id] = (importo[id] || 0) + Number(dd?.properties.totale_disdette || 0); }
  }
  const ids = ordine.sort((x, y) => importo[y] - importo[x]).slice(0, 16);
  const c = ids.length ? await hsr("POST", "/crm/v3/objects/companies/batch/read", { inputs: ids.map((id) => ({ id })), properties: PROP }) : { results: [] };
  const lista = (c.results || []).map((x) => ({ ...voce(x), sub: [voce(x).sub.split(" · ")[0], "disdette " + euro(importo[String(x.id)])].filter(Boolean).join(" · ") }))
    .sort((x, y) => importo[y.id] - importo[x.id]);
  return { totale: Object.keys(importo).length, lista };
}

// ---- dossier ----
async function associati(da, id, verso, limite) {
  try { const j = await hsr("GET", `/crm/v4/objects/${da}/${id}/associations/${verso}?limit=${limite}`); return (j.results || []).map((r) => String(r.toObjectId)); } catch { return []; }
}
const pulisci = (h) => String(h || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

export async function dossierCliente(id) {
  const [s, c, idN, idT, fatti] = await Promise.all([
    schedaAzienda(id),
    hsr("GET", `/crm/v3/objects/companies/${encodeURIComponent(id)}?properties=${PROP.join(",")},numero_di_rinnovi_associati`),
    associati("companies", id, "notes", 12),
    associati("companies", id, "tasks", 20),
    fattiCliente(id).catch(() => []),
  ]);
  const [note, task] = await Promise.all([
    idN.length ? hsr("POST", "/crm/v3/objects/notes/batch/read", { inputs: idN.map((x) => ({ id: x })), properties: ["hs_note_body", "hs_timestamp"] }) : { results: [] },
    idT.length ? hsr("POST", "/crm/v3/objects/tasks/batch/read", { inputs: idT.map((x) => ({ id: x })), properties: ["hs_task_subject", "hs_task_status", "hs_timestamp"] }) : { results: [] },
  ]);
  const p = c.properties || {};
  const per = (k) => fatti.filter((f) => f.categoria === k);
  const riga = (f) => (f.categoria === "impegni" ? `${f.testo}${f.scadenza ? " — entro il " + it(f.scadenza) : ""}${f.stato === "fatto" ? " ✓" : ""}` : f.testo) + ` (${it(f.creato_il)})`;
  const vuoto = ["Ancora niente: raccontamelo a voce."];
  return {
    id: String(id), nome: s.nome,
    sottotitolo: [s.citta || (p.provincia || ""), FASE[p.lifecyclestage] || "", TEAM[p.hubspot_owner_id] ? "di " + TEAM[p.hubspot_owner_id] : ""].filter(Boolean).join(" · "),
    anagrafica: [
      s.citta ? "Città: " + s.citta + (p.provincia ? " (" + p.provincia.replace(/.*\((.*)\)/, "$1") + ")" : "") : "",
      "Fase: " + (FASE[p.lifecyclestage] || "—"),
      "Responsabile: " + (TEAM[p.hubspot_owner_id] || "—"),
      p.total_revenue ? "Fatturato vinto: " + euro(p.total_revenue) : "",
      p.hs_total_deal_value && Number(p.hs_total_deal_value) > 0 ? "In trattativa: " + euro(p.hs_total_deal_value) : "",
      p.be_leader === "Sì" ? "Be Leader: sì" : "",
      s.telefono ? "Telefono: " + s.telefono : "",
      s.ultimaAttivita ? "Ultima attività: " + it(s.ultimaAttivita) : "",
    ].filter(Boolean),
    rami: [
      { lab: "Trattative", desc: s.trattative.length + " trattative in HubSpot.", lista: s.trattative.length ? s.trattative.slice(0, 10).map((t) => `${t.nome} · ${t.fase}${t.importo ? " · " + euro(t.importo) : ""}${t.chiusura ? " · " + it(t.chiusura) : ""}`) : ["Nessuna trattativa."] },
      { lab: "Contatti", desc: "Le persone dello studio in HubSpot.", lista: s.contatti.length ? s.contatti.map((x) => [x.nome, x.ruolo, x.telefono || x.email].filter(Boolean).join(" · ")) : ["Nessun contatto."] },
      ...Object.entries(CATEGORIE).map(([k, nome]) => ({ lab: nome, desc: "Quello che mi hai raccontato tu.", lista: per(k).length ? per(k).map(riga) : vuoto })),
      { lab: "Note recenti", desc: "Le ultime note in HubSpot.", lista: (note.results || []).sort((a, b) => (a.properties.hs_timestamp < b.properties.hs_timestamp ? 1 : -1)).slice(0, 6).map((n) => `${it(n.properties.hs_timestamp)} · ${pulisci(n.properties.hs_note_body).slice(0, 140)}`).concat((note.results || []).length ? [] : ["Nessuna nota."]) },
      { lab: "Attività aperte", desc: "Le attività HubSpot ancora da fare.", lista: (() => { const a = (task.results || []).filter((t) => t.properties.hs_task_status !== "COMPLETED").map((t) => `${it(t.properties.hs_timestamp)} · ${t.properties.hs_task_subject || "Attività"}`); return a.length ? a : ["Nessuna attività aperta."]; })() },
    ],
  };
}

export function dossierPerVoce(d) {
  const r = [`${d.nome} — ${d.sottotitolo}`, ...d.anagrafica];
  for (const x of d.rami) r.push(`${x.lab.toUpperCase()}: ${x.lista.slice(0, 6).join(" | ")}`);
  return r.join("\n");
}

// ---- trova l'azienda a partire da un nome o un id ----
export async function trovaAzienda(chi) {
  const t = String(chi || "").trim();
  if (!t) return { errore: "manca il nome del cliente" };
  if (/^\d{5,}$/.test(t)) { const c = await hsr("GET", `/crm/v3/objects/companies/${t}?properties=name`); return { id: t, nome: c.properties.name }; }
  const v = await cercaAziende(t);
  if (!v.length) return { errore: `nessuna azienda trovata per "${t}"` };
  const esatta = v.find((a) => a.nome.toLowerCase() === t.toLowerCase());
  if (esatta || v.length === 1) return { id: (esatta || v[0]).id, nome: (esatta || v[0]).nome };
  return { scelta: v.map((a) => `${a.nome}${a.citta ? " (" + a.citta + ")" : ""} [id ${a.id}]`) };
}

export async function nuovoFatto({ cliente, categoria, testo, scadenza, copiaHubspot = true }) {
  if (!CATEGORIE[categoria]) return { errore: "categoria non valida: usa studio, esigenze, relazione o impegni" };
  if (!String(testo || "").trim()) return { errore: "manca il testo da salvare" };
  const a = await trovaAzienda(cliente);
  if (a.errore || a.scelta) return a;
  let nota = null;
  if (copiaHubspot) {
    try { const n = await creaNota(a.id, `<p><strong>[FIM · ${CATEGORIE[categoria]}]</strong> ${String(testo).replace(/</g, "&lt;")}${scadenza ? " — entro il " + it(scadenza) : ""}</p>`); nota = n && n.id; } catch { nota = null; }
  }
  const f = await salvaFatto({ aziendaId: a.id, azienda: a.nome, categoria, testo, scadenza, notaHubspot: nota });
  return { ok: true, id: f && f.id, azienda: a.nome, nota: !!nota };
}

export async function elencoImpegni(cliente) {
  let id;
  if (cliente) { const a = await trovaAzienda(cliente); if (a.errore || a.scelta) return a; id = a.id; }
  const v = await impegniAperti(id);
  return { ok: true, impegni: v.map((f) => `[id ${f.id}] ${f.azienda}: ${f.testo}${f.scadenza ? " — entro il " + it(f.scadenza) : ""}`) };
}
