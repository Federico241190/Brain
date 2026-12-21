// Collegamento a HubSpot con una chiave di servizio.
// Variabili d'ambiente: HUBSPOT_TOKEN, HUBSPOT_OWNER_ID (facoltativa, owner di Federico)

import { locale, giornoLocale, conFuso } from "./microsoft.js";

const BASE = "https://api.hubapi.com";
export const OWNER = (process.env.HUBSPOT_OWNER_ID || "31380290").trim();

export function hsPronto() {
  return !!(process.env.HUBSPOT_TOKEN || "").trim();
}

export async function hs(metodo, percorso, corpo) {
  const r = await fetch(BASE + percorso, {
    method: metodo,
    headers: {
      Authorization: "Bearer " + (process.env.HUBSPOT_TOKEN || "").trim(),
      ...(corpo ? { "Content-Type": "application/json" } : {}),
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  if (r.status === 204) return null;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("HubSpot " + r.status + ": " + (j.message || "").slice(0, 160));
  return j;
}

const euro = (n) => (n == null || n === "" ? "" : Math.round(Number(n)).toLocaleString("it-IT") + " €");
const data = (iso) => (iso ? locale(new Date(iso)).slice(0, 10) : "");

// ---- pipeline: etichette delle fasi ----
let fasi = null;
async function etichetteFasi() {
  if (fasi) return fasi;
  try {
    const j = await hs("GET", "/crm/v3/pipelines/deals");
    fasi = {};
    for (const p of j.results || []) for (const s of p.stages || []) fasi[s.id] = { nome: s.label, pipeline: p.label };
  } catch { fasi = {}; }
  return fasi;
}

// ---- attività (compiti) ----
export async function compiti({ finoA = giornoLocale(2) } = {}) {
  const j = await hs("POST", "/crm/v3/objects/tasks/search", {
    filterGroups: [{ filters: [
      { propertyName: "hubspot_owner_id", operator: "EQ", value: OWNER },
      { propertyName: "hs_task_status", operator: "NEQ", value: "COMPLETED" },
      { propertyName: "hs_timestamp", operator: "LT", value: String(new Date(conFuso(finoA)).getTime()) },
    ] }],
    properties: ["hs_task_subject", "hs_timestamp", "hs_task_priority", "hs_task_status", "hs_task_type"],
    sorts: [{ propertyName: "hs_timestamp", direction: "ASCENDING" }],
    limit: 30,
  });
  const oggi = giornoLocale(0).slice(0, 10);
  return (j.results || []).map((t) => {
    const p = t.properties, scad = data(p.hs_timestamp);
    return { id: t.id, titolo: p.hs_task_subject || "(senza titolo)", scadenza: scad, scaduto: scad < oggi, priorita: p.hs_task_priority || "", tipo: p.hs_task_type || "" };
  });
}

export async function creaCompito({ titolo, scadenza, nota, aziendaId }) {
  const quando = conFuso((scadenza.length === 10 ? scadenza + "T09:00" : scadenza));
  return hs("POST", "/crm/v3/objects/tasks", {
    properties: { hs_task_subject: titolo, hs_task_body: nota || "", hs_timestamp: quando, hs_task_status: "NOT_STARTED", hs_task_type: "TODO", hubspot_owner_id: OWNER },
    ...(aziendaId ? { associations: [{ to: { id: String(aziendaId) }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 192 }] }] } : {}),
  });
}

export async function completaCompito(id) {
  return hs("PATCH", "/crm/v3/objects/tasks/" + encodeURIComponent(id), { properties: { hs_task_status: "COMPLETED" } });
}

export async function rimandaCompito(id, scadenza) {
  const quando = conFuso((scadenza.length === 10 ? scadenza + "T09:00" : scadenza));
  return hs("PATCH", "/crm/v3/objects/tasks/" + encodeURIComponent(id), { properties: { hs_timestamp: quando } });
}

// ---- trattative ----
export async function trattativeAperte() {
  const f = await etichetteFasi();
  const j = await hs("POST", "/crm/v3/objects/deals/search", {
    filterGroups: [{ filters: [
      { propertyName: "hubspot_owner_id", operator: "EQ", value: OWNER },
      { propertyName: "hs_is_closed", operator: "EQ", value: "false" },
    ] }],
    properties: ["dealname", "amount", "dealstage", "closedate", "fornitore"],
    sorts: [{ propertyName: "closedate", direction: "ASCENDING" }],
    limit: 100,
  });
  const lista = (j.results || []).map((d) => {
    const p = d.properties;
    return { id: d.id, nome: p.dealname || "", importo: Number(p.amount || 0), fase: (f[p.dealstage] && f[p.dealstage].nome) || p.dealstage || "", chiusura: data(p.closedate), fornitore: p.fornitore || "" };
  });
  return { totale: j.total ?? lista.length, valore: lista.reduce((s, d) => s + d.importo, 0), lista };
}

// ---- aziende ----
export async function cercaAziende(testo) {
  const j = await hs("POST", "/crm/v3/objects/companies/search", {
    query: String(testo).slice(0, 80),
    properties: ["name", "city", "phone", "lifecyclestage", "hubspot_owner_id"],
    limit: 6,
  });
  return (j.results || []).map((c) => ({ id: c.id, nome: c.properties.name || "", citta: c.properties.city || "", telefono: c.properties.phone || "", fase: c.properties.lifecyclestage || "" }));
}

async function associati(da, id, verso, limite) {
  try {
    const j = await hs("GET", `/crm/v4/objects/${da}/${id}/associations/${verso}?limit=${limite}`);
    return (j.results || []).map((r) => String(r.toObjectId));
  } catch { return []; }
}

export async function schedaAzienda(id) {
  const f = await etichetteFasi();
  const c = await hs("GET", `/crm/v3/objects/companies/${encodeURIComponent(id)}?properties=name,city,address,phone,lifecyclestage,notes_last_updated,hs_last_sales_activity_timestamp,num_associated_deals`);
  const [idC, idD] = await Promise.all([associati("companies", id, "contacts", 8), associati("companies", id, "deals", 15)]);
  const [contatti, deal] = await Promise.all([
    idC.length ? hs("POST", "/crm/v3/objects/contacts/batch/read", { inputs: idC.map((x) => ({ id: x })), properties: ["firstname", "lastname", "email", "phone", "mobilephone", "jobtitle"] }) : { results: [] },
    idD.length ? hs("POST", "/crm/v3/objects/deals/batch/read", { inputs: idD.map((x) => ({ id: x })), properties: ["dealname", "amount", "dealstage", "closedate", "hs_is_closed", "hs_is_closed_won", "fornitore"] }) : { results: [] },
  ]);
  const p = c.properties;
  return {
    id, nome: p.name, citta: p.city || "", indirizzo: p.address || "", telefono: p.phone || "", fase: p.lifecyclestage || "",
    ultimaAttivita: data(p.hs_last_sales_activity_timestamp || p.notes_last_updated),
    contatti: (contatti.results || []).map((x) => {
      const q = x.properties;
      return { nome: [q.firstname, q.lastname].filter(Boolean).join(" "), ruolo: q.jobtitle || "", email: q.email || "", telefono: q.mobilephone || q.phone || "" };
    }),
    trattative: (deal.results || []).map((x) => {
      const q = x.properties;
      return { nome: q.dealname, importo: Number(q.amount || 0), fase: (f[q.dealstage] && f[q.dealstage].nome) || q.dealstage, chiusura: data(q.closedate), stato: q.hs_is_closed === "true" ? (q.hs_is_closed_won === "true" ? "vinta" : "persa") : "aperta", fornitore: q.fornitore || "" };
    }).sort((a, b) => (a.chiusura < b.chiusura ? 1 : -1)),
  };
}

export async function creaNota(aziendaId, testo) {
  return hs("POST", "/crm/v3/objects/notes", {
    properties: { hs_note_body: testo, hs_timestamp: new Date().toISOString(), hubspot_owner_id: OWNER },
    associations: [{ to: { id: String(aziendaId) }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 190 }] }],
  });
}

// ---- testi per la voce ----
export function formattaCompiti(lista) {
  if (!lista.length) return "Nessuna attività in scadenza.";
  return lista.map((t) => `- ${t.scaduto ? "SCADUTA " : ""}${t.scadenza.split("-").reverse().join("/")}: ${t.titolo}${t.priorita === "HIGH" ? " [alta priorità]" : ""} [id ${t.id}]`).join("\n");
}

export function formattaTrattative(t, max = 12) {
  if (!t.lista.length) return "Nessuna trattativa aperta.";
  const righe = t.lista.slice(0, max).map((d) => `- ${d.nome}${d.importo ? ", " + euro(d.importo) : ""}, fase ${d.fase}${d.chiusura ? ", chiusura prevista " + d.chiusura.split("-").reverse().join("/") : ""}${d.fornitore ? " (" + d.fornitore + ")" : ""}`);
  return `${t.totale} trattative aperte per ${euro(t.valore)}. Le prime per data di chiusura:\n` + righe.join("\n");
}

export function formattaScheda(s) {
  const r = [`${s.nome}${s.citta ? ", " + s.citta : ""}. Fase: ${s.fase || "n.d."}. Ultima attività: ${s.ultimaAttivita || "n.d."}. Telefono: ${s.telefono || "n.d."}.`];
  if (s.contatti.length) r.push("Contatti: " + s.contatti.map((c) => `${c.nome}${c.ruolo ? " (" + c.ruolo + ")" : ""}${c.telefono ? " " + c.telefono : ""}${c.email ? " " + c.email : ""}`).join("; ") + ".");
  if (s.trattative.length) r.push("Trattative: " + s.trattative.slice(0, 8).map((d) => `${d.nome} ${d.stato}${d.importo ? " " + euro(d.importo) : ""}, ${d.fase}${d.chiusura ? " (" + d.chiusura.split("-").reverse().join("/") + ")" : ""}`).join("; ") + ".");
  return r.join("\n");
}

export { euro };
