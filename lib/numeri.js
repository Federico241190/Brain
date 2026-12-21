// Numeri commerciali e check del team, calcolati da HubSpot.
import { hs, euro, OWNER } from "./hubspot.js";
import { locale, giornoLocale, conFuso } from "./microsoft.js";

export const TEAM = {
  "31380290": "Federico", "31920553": "Gabriele", "31920559": "Eleonora", "40241233": "Monica",
  "31726445": "Alberto", "50423808": "Matteo Tucci", "61524196": "Pietro Guzzetti",
};
const ATTIVI = ["31380290", "31920553", "31920559", "40241233"];
const nome = (id) => TEAM[String(id)] || "owner " + id;
const ms = (s) => String(new Date(conFuso(s)).getTime());

// ---- periodi (ora di Roma) ----
export function periodo(chiave = "mese", dal, al) {
  const oggi = giornoLocale(0).slice(0, 10);
  const d = new Date(oggi + "T12:00:00Z");
  const iso = (x) => x.toISOString().slice(0, 10);
  if (dal && /^\d{4}-\d{2}-\d{2}$/.test(dal)) {
    const fine = al && /^\d{4}-\d{2}-\d{2}$/.test(al) ? al : oggi;
    const f = new Date(fine + "T12:00:00Z"); f.setUTCDate(f.getUTCDate() + 1);
    return { nome: `dal ${dal} al ${fine}`, da: dal, a: iso(f) };
  }
  const k = String(chiave).toLowerCase();
  if (k.startsWith("sett")) {
    const lun = new Date(d); lun.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    const fine = new Date(lun); fine.setUTCDate(lun.getUTCDate() + 7);
    if (k.includes("scorsa") || k.includes("prec")) { lun.setUTCDate(lun.getUTCDate() - 7); fine.setUTCDate(fine.getUTCDate() - 7); return { nome: "settimana scorsa", da: iso(lun), a: iso(fine) }; }
    return { nome: "questa settimana", da: iso(lun), a: iso(fine) };
  }
  if (k.startsWith("anno")) return { nome: "anno " + oggi.slice(0, 4), da: oggi.slice(0, 4) + "-01-01", a: (Number(oggi.slice(0, 4)) + 1) + "-01-01" };
  if (k.includes("scorso") || k.includes("prec")) {
    const p = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)), f = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
    return { nome: "mese scorso", da: iso(p), a: iso(f) };
  }
  const p = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)), f = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  return { nome: "questo mese", da: iso(p), a: iso(f) };
}

async function cercaTutti(tipo, corpo, max = 400) {
  let out = [], after, totale = 0;
  do {
    const j = await hs("POST", `/crm/v3/objects/${tipo}/search`, { ...corpo, limit: 100, ...(after ? { after } : {}) });
    totale = j.total ?? totale;
    out = out.concat(j.results || []);
    after = j.paging && j.paging.next && j.paging.next.after;
  } while (after && out.length < max && out.length < 9900);
  out.totale = Math.max(totale, out.length);
  return out;
}

let esitiChiamate = null;
async function nomiEsiti() {
  if (esitiChiamate) return esitiChiamate;
  const base = {
    "79294439-71a0-4a5a-9257-0875611b443b": "appuntamento fissato", "e3fca761-3f00-4792-9ba9-dc61c496eaa1": "non interessato",
    "9d9162e7-6cf3-4944-bf63-4dff82258764": "occupato", "f240bbac-87c9-4f6e-bf70-924b57d47db7": "connesso",
    "a4c4c377-d246-4b32-a13b-75a56a4cd0ff": "lasciato messaggio in tempo reale", "b2cf5968-551e-4856-9783-52b3da59a7d0": "lasciato messaggio in segreteria",
    "73a0d17f-1163-4015-bdd5-ec830791da20": "nessuna risposta", "17b47fee-58de-441e-a44c-c6300d46f273": "numero errato",
    "d1388698-d557-4085-8819-2daa17da7695": "accantonato",
  };
  try {
    const j = await hs("GET", "/crm/v3/properties/calls/hs_call_disposition");
    for (const o of j.options || []) if (o.value && o.label) base[o.value] = o.label.toLowerCase();
  } catch {}
  return (esitiChiamate = base);
}

async function righeNormo(dealIds) {
  if (!dealIds.length) return [];
  const ass = await hs("POST", "/crm/v4/associations/deals/line_items/batch/read", { inputs: dealIds.map((id) => ({ id })) }).catch(() => ({ results: [] }));
  const mappa = {};
  for (const r of ass.results || []) for (const t of r.to || []) mappa[t.toObjectId] = r.from.id;
  const ids = Object.keys(mappa);
  if (!ids.length) return [];
  let righe = [];
  for (let i = 0; i < ids.length; i += 100) {
    const j = await hs("POST", "/crm/v3/objects/line_items/batch/read", { inputs: ids.slice(i, i + 100).map((id) => ({ id })), properties: ["name", "amount", "quantity"] });
    righe = righe.concat(j.results || []);
  }
  return righe.filter((r) => /normo/i.test(r.properties.name || "")).map((r) => ({ deal: mappa[r.id], importo: Number(r.properties.amount || 0), quantita: Number(r.properties.quantity || 1) }));
}

const TIPI_TRATT = ["New names TS", "New names EC", "Upselling TS", "Upselling EC"];
function tipiDa(t) {
  if (!t) return null;
  const k = String(t).toLowerCase().replace(/[^a-z ]/g, "");
  const out = TIPI_TRATT.filter((v) => {
    const vv = v.toLowerCase();
    const okTipo = /new|nuov/.test(k) ? vv.startsWith("new") : /up/.test(k) ? vv.startsWith("up") : true;
    const okForn = /\bts\b|teamsystem/.test(k) ? vv.endsWith("ts") : /\bec\b|euroconference/.test(k) ? vv.endsWith("ec") : true;
    return okTipo && okForn;
  });
  return out.length && out.length < 4 ? out : null;
}
function fornitoreDa(f) {
  if (!f) return null;
  return /euro|ec\b/i.test(f) ? "Euroconference" : /team|ts\b/i.test(f) ? "TeamSystem" : null;
}
function origineDa(o) {
  if (!o) return null;
  const m = { "be leader": "Be Leader", beleader: "Be Leader", campagna: "Campagna", inbound: "Inbound", marketing: "Marketing", outbound: "Outbound" };
  return m[String(o).toLowerCase().trim()] || null;
}

async function righeDi(dealIds, filtroNome) {
  if (!dealIds.length) return [];
  let mappa = {};
  for (let i = 0; i < dealIds.length; i += 100) {
    const ass = await hs("POST", "/crm/v4/associations/deals/line_items/batch/read", { inputs: dealIds.slice(i, i + 100).map((id) => ({ id })) }).catch(() => ({ results: [] }));
    for (const r of ass.results || []) for (const t of r.to || []) mappa[t.toObjectId] = r.from.id;
  }
  const ids = Object.keys(mappa);
  let righe = [];
  for (let i = 0; i < ids.length; i += 100) {
    const j = await hs("POST", "/crm/v3/objects/line_items/batch/read", { inputs: ids.slice(i, i + 100).map((id) => ({ id })), properties: ["name", "amount", "quantity"] });
    righe = righe.concat(j.results || []);
  }
  const re = filtroNome instanceof RegExp ? filtroNome : new RegExp(String(filtroNome).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, ".*"), "i");
  return righe.filter((r) => re.test(r.properties.name || "")).map((r) => ({ deal: mappa[r.id], nome: r.properties.name, importo: Number(r.properties.amount || 0), quantita: Number(r.properties.quantity || 1) }));
}

// Numeri delle trattative con qualsiasi combinazione di filtri
export async function numeri({ periodo: chiave, dal, al, owner, fornitore, tipo, origine, prodotto, stato = "vinte", pipeline = "default" } = {}) {
  const st = String(stato || "vinte").toLowerCase();
  const conPeriodo = !!(chiave || dal) || st !== "aperte";
  const P = periodo(chiave || "mese", dal, al);
  const campoData = st.startsWith("cre") ? "createdate" : "closedate";
  const f = [];
  if (pipeline) f.push({ propertyName: "pipeline", operator: "EQ", value: pipeline === "rinnovi" ? "3671802076" : pipeline === "delivery" ? "3672496369" : "default" });
  if (st.startsWith("vint")) f.push({ propertyName: "hs_is_closed_won", operator: "EQ", value: "true" });
  else if (st.startsWith("pers")) { f.push({ propertyName: "hs_is_closed", operator: "EQ", value: "true" }); f.push({ propertyName: "hs_is_closed_won", operator: "EQ", value: "false" }); }
  else if (st.startsWith("apert")) f.push({ propertyName: "hs_is_closed", operator: "EQ", value: "false" });
  else if (st.startsWith("prev")) f.push({ propertyName: "dealstage", operator: "IN", values: ["contractsent", "6395458754"] });
  if (conPeriodo) {
    f.push({ propertyName: campoData, operator: "GTE", value: ms(P.da + "T00:00") });
    f.push({ propertyName: campoData, operator: "LT", value: ms(P.a + "T00:00") });
  }
  const filtriTesto = [];
  if (owner) { f.push({ propertyName: "hubspot_owner_id", operator: "EQ", value: String(owner) }); filtriTesto.push("persona " + nome(owner)); }
  const fo = fornitoreDa(fornitore); if (fo) { f.push({ propertyName: "fornitore", operator: "EQ", value: fo }); filtriTesto.push("fornitore " + fo); }
  const ti = tipiDa(tipo); if (ti) { f.push({ propertyName: "tipo_trattativa", operator: "IN", values: ti }); filtriTesto.push("tipo " + ti.join("/")); }
  const or = origineDa(origine); if (or) { f.push({ propertyName: "origine_deal", operator: "EQ", value: or }); filtriTesto.push("origine " + or); }

  let deal = (await cercaTutti("deals", { filterGroups: [{ filters: f }], properties: ["dealname", "amount", "fornitore", "tipo_trattativa", "origine_deal", "hubspot_owner_id", "closedate", "createdate", "dealstage"], sorts: [{ propertyName: campoData, direction: "DESCENDING" }] }, 1000))
    .map((d) => ({ id: d.id, ...d.properties, amount: Number(d.properties.amount || 0) }));

  let righeProdotto = null;
  if (prodotto) {
    righeProdotto = await righeDi(deal.map((d) => d.id), prodotto);
    const ids = new Set(righeProdotto.map((r) => r.deal));
    deal = deal.filter((d) => ids.has(d.id));
    filtriTesto.push("prodotto " + prodotto);
  }
  const somma = (arr) => arr.reduce((s, d) => s + d.amount, 0);
  const per = (campo, trasf = (x) => x) => deal.reduce((m, d) => { const k = trasf(d[campo]) || "non indicato"; m[k] = (m[k] || 0) + d.amount; return m; }, {});
  const normo = prodotto ? null : await righeDi(deal.map((d) => d.id), /normo/i).catch(() => []);
  const tipoDi = Object.fromEntries(deal.map((d) => [d.id, d.tipo_trattativa || ""]));
  return {
    periodo: conPeriodo ? P : { nome: "tutte, senza limite di data" },
    stato: st, filtri: filtriTesto,
    trattative: deal.length, totale: somma(deal),
    perFornitore: fo ? null : per("fornitore"),
    perTipo: ti ? null : per("tipo_trattativa"),
    perOrigine: or ? null : per("origine_deal"),
    perPersona: owner ? null : per("hubspot_owner_id", nome),
    prodotto: righeProdotto ? { pezzi: righeProdotto.reduce((s, r) => s + r.quantita, 0), importoRighe: righeProdotto.reduce((s, r) => s + r.importo, 0) } : null,
    normo: normo ? { pezzi: normo.reduce((s, r) => s + r.quantita, 0), fatturato: normo.reduce((s, r) => s + r.importo, 0), nuovi: normo.filter((r) => /new/i.test(tipoDi[r.deal])).reduce((s, r) => s + r.quantita, 0) } : null,
    elenco: deal.slice(0, 12).map((d) => ({ nome: d.dealname, importo: d.amount, persona: nome(d.hubspot_owner_id), data: (d[campoData] || "").slice(0, 10) })),
  };
}

export function formattaNumeri(n) {
  const kv = (o) => o && Object.entries(o).filter(([, x]) => x).sort((a, b) => b[1] - a[1]).map(([k, x]) => `${k} ${euro(x)}`).join(", ");
  const etich = { vinte: "vinte", perse: "perse", aperte: "aperte", create: "create", preventivi: "con preventivo inviato o in firma" };
  const r = [
    `Trattative ${etich[Object.keys(etich).find((k) => n.stato.startsWith(k.slice(0, 4)))] || n.stato}, ${n.periodo.nome}${n.periodo.da ? ` (${n.periodo.da} - ${n.periodo.a}, fine esclusa)` : ""}${n.filtri.length ? ", filtri: " + n.filtri.join(", ") : ", nessun altro filtro"}.`,
    `Risultato: ${n.trattative} trattative per ${euro(n.totale)}.`,
  ];
  if (n.prodotto) r.push(`Righe del prodotto: ${n.prodotto.pezzi} pezzi per ${euro(n.prodotto.importoRighe)}.`);
  if (n.trattative) {
    if (n.perFornitore) r.push("Per fornitore: " + kv(n.perFornitore) + ".");
    if (n.perTipo) r.push("Per tipo: " + kv(n.perTipo) + ".");
    if (n.perPersona) r.push("Per persona: " + kv(n.perPersona) + ".");
    if (n.perOrigine) r.push("Per origine: " + kv(n.perOrigine) + ".");
    if (n.normo && n.normo.pezzi) r.push(`Di cui Normo AI: ${n.normo.pezzi} pezzi (${n.normo.nuovi} a nuovi clienti), ${euro(n.normo.fatturato)}.`);
    r.push("Elenco (più recenti): " + n.elenco.map((d) => `${d.nome} ${euro(d.importo)} (${d.persona}, ${d.data})`).join("; ") + (n.trattative > n.elenco.length ? `; e altre ${n.trattative - n.elenco.length}.` : "."));
  }
  return r.join("\n");
}

// Attività, appuntamenti e chiamate con filtri
export async function attivita({ tipo = "attivita", owner, periodo: chiave, dal, al, stato } = {}) {
  const t = String(tipo).toLowerCase();
  const oggetto = t.startsWith("app") || t.startsWith("riun") ? "meetings" : t.startsWith("chiam") ? "calls" : "tasks";
  const campo = oggetto === "meetings" ? "hs_meeting_start_time" : "hs_timestamp";
  const f = [];
  if (owner) f.push({ propertyName: "hubspot_owner_id", operator: "EQ", value: String(owner) });
  let P = null;
  const st = String(stato || "").toLowerCase();
  if (oggetto === "tasks" && st.startsWith("scad")) {
    f.push({ propertyName: "hs_task_status", operator: "NEQ", value: "COMPLETED" });
    f.push({ propertyName: campo, operator: "LT", value: String(Date.now()) });
  } else {
    if (oggetto === "tasks" && st.startsWith("apert")) f.push({ propertyName: "hs_task_status", operator: "NEQ", value: "COMPLETED" });
    if (oggetto === "tasks" && st.startsWith("comp")) f.push({ propertyName: "hs_task_status", operator: "EQ", value: "COMPLETED" });
    if (chiave || dal || oggetto !== "tasks") {
      P = periodo(chiave || "settimana", dal, al);
      f.push({ propertyName: campo, operator: "GTE", value: ms(P.da + "T00:00") });
      f.push({ propertyName: campo, operator: "LT", value: ms(P.a + "T00:00") });
    }
  }
  const prop = oggetto === "meetings" ? ["hs_meeting_title", "hs_meeting_start_time", "hubspot_owner_id", "hs_meeting_outcome"]
    : oggetto === "calls" ? ["hs_call_title", "hs_timestamp", "hubspot_owner_id", "hs_call_disposition", "hs_call_direction"]
    : ["hs_task_subject", "hs_timestamp", "hubspot_owner_id", "hs_task_status"];
  const v = await cercaTutti(oggetto, { filterGroups: [{ filters: f }], properties: prop, sorts: [{ propertyName: campo, direction: "DESCENDING" }] }, 5000);
  const nomiE = oggetto === "calls" ? await nomiEsiti() : {};
  const perPersona = v.reduce((m, x) => { const k = nome(x.properties.hubspot_owner_id); m[k] = (m[k] || 0) + 1; return m; }, {});
  const titolo = (x) => x.properties.hs_meeting_title || x.properties.hs_call_title || x.properties.hs_task_subject || "(senza titolo)";
  const esiti = oggetto === "calls" ? v.reduce((m, x) => { const k = nomiE[x.properties.hs_call_disposition] || x.properties.hs_call_disposition || "senza esito"; m[k] = (m[k] || 0) + 1; return m; }, {}) : null;
  return { oggetto, periodo: P, stato: st, totale: v.totale, campione: v.length, perPersona, esiti, elenco: v.slice(0, 12).map((x) => `${titolo(x)} (${nome(x.properties.hubspot_owner_id)}, ${String(x.properties[campo] || "").slice(0, 10)})`) };
}

export function formattaAttivita(a) {
  const nomi = { tasks: "attività", meetings: "appuntamenti", calls: "chiamate" };
  return [
    `${a.totale} ${nomi[a.oggetto]}${a.campione < a.totale ? ` (ripartizioni calcolate sulle ultime ${a.campione})` : ""}${a.stato ? " (" + a.stato + ")" : ""}${a.periodo ? ", " + a.periodo.nome + ` (${a.periodo.da} - ${a.periodo.a}, fine esclusa)` : ""}.`,
    "Per persona: " + (Object.entries(a.perPersona).map(([k, v]) => `${k} ${v}`).join(", ") || "nessuno") + ".",
    ...(a.esiti ? ["Esiti: " + Object.entries(a.esiti).map(([k, v]) => `${k} ${v}`).join(", ") + "."] : []),
    ...(a.elenco.length ? ["Ultimi: " + a.elenco.join("; ") + "."] : []),
  ].join("\n");
}

// ---- check del team ----
export async function checkTeam() {
  const ora = String(Date.now());
  const tra7 = ms(giornoLocale(7));
  const fa14 = String(Date.now() - 14 * 864e5);
  const lun = periodo("settimana");
  const out = [];
  for (const id of ATTIVI) {
    const r = { persona: nome(id) };
    const conta = async (tipo, filters) => {
      const j = await hs("POST", `/crm/v3/objects/${tipo}/search`, { filterGroups: [{ filters: [{ propertyName: "hubspot_owner_id", operator: "EQ", value: id }, ...filters] }], properties: ["hs_object_id"], limit: 1 });
      return j.total || 0;
    };
    try { r.attivitaScadute = await conta("tasks", [{ propertyName: "hs_task_status", operator: "NEQ", value: "COMPLETED" }, { propertyName: "hs_timestamp", operator: "LT", value: ora }]); } catch { r.attivitaScadute = null; }
    try {
      const aperte = await cercaTutti("deals", { filterGroups: [{ filters: [{ propertyName: "hubspot_owner_id", operator: "EQ", value: id }, { propertyName: "pipeline", operator: "EQ", value: "default" }, { propertyName: "hs_is_closed", operator: "EQ", value: "false" }] }], properties: ["amount", "hs_lastmodifieddate", "notes_last_updated", "dealname"] }, 300);
      r.trattativeAperte = aperte.length;
      r.valoreAperto = aperte.reduce((s, d) => s + Number(d.properties.amount || 0), 0);
      const ferme = aperte.filter((d) => { const u = d.properties.notes_last_updated || d.properties.hs_lastmodifieddate; return !u || new Date(u).getTime() < Number(fa14); });
      r.trattativeFerme = ferme.length;
      r.esempiFerme = ferme.slice(0, 3).map((d) => d.properties.dealname);
    } catch { r.trattativeAperte = null; }
    try { r.riunioniProssimi7gg = await conta("meetings", [{ propertyName: "hs_meeting_start_time", operator: "GTE", value: ora }, { propertyName: "hs_meeting_start_time", operator: "LT", value: tra7 }]); } catch { r.riunioniProssimi7gg = null; }
    try { r.chiamateSettimana = await conta("calls", [{ propertyName: "hs_timestamp", operator: "GTE", value: ms(lun.da + "T00:00") }]); } catch { r.chiamateSettimana = null; }
    out.push(r);
  }
  return out;
}

export function formattaTeam(lista) {
  return lista.map((r) => {
    const p = [];
    if (r.attivitaScadute != null) p.push(`${r.attivitaScadute} attività scadute`);
    if (r.trattativeAperte != null) p.push(`${r.trattativeAperte} trattative aperte (${euro(r.valoreAperto)}), di cui ${r.trattativeFerme} ferme da più di 14 giorni${r.esempiFerme && r.esempiFerme.length ? " es. " + r.esempiFerme.join("; ") : ""}`);
    if (r.riunioniProssimi7gg != null) p.push(`${r.riunioniProssimi7gg} appuntamenti nei prossimi 7 giorni`);
    if (r.chiamateSettimana != null) p.push(`${r.chiamateSettimana} chiamate registrate questa settimana`);
    return `- ${r.persona}: ${p.join("; ") || "dati non disponibili"}.`;
  }).join("\n");
}

// ---- catalogo prodotti, per i preventivi ----
export async function catalogo(testo) {
  const j = await hs("POST", "/crm/v3/objects/products/search", {
    query: String(testo || "").slice(0, 80),
    properties: ["name", "price", "famiglia", "fornitore_principale", "recurringbillingfrequency", "hs_sku", "description"],
    limit: 10,
  });
  return (j.results || []).map((p) => ({ id: p.id, nome: p.properties.name, prezzo: Number(p.properties.price || 0), famiglia: p.properties.famiglia || "", fornitore: p.properties.fornitore_principale || "", frequenza: p.properties.recurringbillingfrequency || "una tantum" }));
}

export { OWNER, nome };
