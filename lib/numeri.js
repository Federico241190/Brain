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
  let out = [], after;
  do {
    const j = await hs("POST", `/crm/v3/objects/${tipo}/search`, { ...corpo, limit: 100, ...(after ? { after } : {}) });
    out = out.concat(j.results || []);
    after = j.paging && j.paging.next && j.paging.next.after;
  } while (after && out.length < max);
  return out;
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

export async function numeri({ periodo: chiave = "mese", dal, al, owner } = {}) {
  const P = periodo(chiave, dal, al);
  const filtri = [
    { propertyName: "pipeline", operator: "EQ", value: "default" },
    { propertyName: "hs_is_closed_won", operator: "EQ", value: "true" },
    { propertyName: "closedate", operator: "GTE", value: ms(P.da + "T00:00") },
    { propertyName: "closedate", operator: "LT", value: ms(P.a + "T00:00") },
  ];
  if (owner) filtri.push({ propertyName: "hubspot_owner_id", operator: "EQ", value: String(owner) });
  const vinti = (await cercaTutti("deals", { filterGroups: [{ filters: filtri }], properties: ["dealname", "amount", "fornitore", "tipo_trattativa", "origine_deal", "hubspot_owner_id"] }))
    .map((d) => ({ id: d.id, ...d.properties, amount: Number(d.properties.amount || 0) }));

  const somma = (arr) => arr.reduce((s, d) => s + d.amount, 0);
  const per = (campo) => vinti.reduce((m, d) => { const k = d[campo] || "non indicato"; m[k] = (m[k] || 0) + d.amount; return m; }, {});
  const normo = await righeNormo(vinti.map((d) => d.id)).catch(() => []);
  const tipoDi = Object.fromEntries(vinti.map((d) => [d.id, d.tipo_trattativa || ""]));
  const nuoviNormo = normo.filter((r) => /new/i.test(tipoDi[r.deal])), upNormo = normo.filter((r) => !/new/i.test(tipoDi[r.deal]));

  // pipeline attesa: preventivi inviati o in firma con chiusura prevista nel periodo
  const attese = (await cercaTutti("deals", { filterGroups: [{ filters: [
    { propertyName: "pipeline", operator: "EQ", value: "default" },
    { propertyName: "dealstage", operator: "IN", values: ["contractsent", "6395458754"] },
    { propertyName: "closedate", operator: "GTE", value: ms(P.da + "T00:00") },
    { propertyName: "closedate", operator: "LT", value: ms(P.a + "T00:00") },
    ...(owner ? [{ propertyName: "hubspot_owner_id", operator: "EQ", value: String(owner) }] : []),
  ] }], properties: ["amount"] }, 200)).map((d) => Number(d.properties.amount || 0));

  return {
    periodo: P,
    vinto: { totale: somma(vinti), trattative: vinti.length, perFornitore: per("fornitore"), perTipo: per("tipo_trattativa"), perOwner: Object.fromEntries(Object.entries(per("hubspot_owner_id")).map(([k, v]) => [nome(k), v])) },
    beLeader: somma(vinti.filter((d) => d.origine_deal === "Be Leader")),
    normo: { pezzi: normo.reduce((s, r) => s + r.quantita, 0), fatturato: normo.reduce((s, r) => s + r.importo, 0), nuovi: nuoviNormo.reduce((s, r) => s + r.quantita, 0), upselling: upNormo.reduce((s, r) => s + r.quantita, 0) },
    inArrivo: { trattative: attese.length, valore: attese.reduce((s, x) => s + x, 0) },
  };
}

export function formattaNumeri(n) {
  const v = n.vinto, kv = (o) => Object.entries(o).filter(([, x]) => x).map(([k, x]) => `${k} ${euro(x)}`).join(", ") || "nessuno";
  return [
    `Periodo: ${n.periodo.nome} (${n.periodo.da} - ${n.periodo.a}, fine esclusa).`,
    `Vinto: ${euro(v.totale)} su ${v.trattative} trattative. Per fornitore: ${kv(v.perFornitore)}.`,
    `Per tipo: ${kv(v.perTipo)}. Per persona: ${kv(v.perOwner)}.`,
    `Origine Be Leader: ${euro(n.beLeader)}.`,
    `Normo AI: ${n.normo.pezzi} pezzi (${n.normo.nuovi} nuovi clienti, ${n.normo.upselling} upselling), ${euro(n.normo.fatturato)}.`,
    `In arrivo nel periodo (preventivi inviati o in firma): ${n.inArrivo.trattative} trattative per ${euro(n.inArrivo.valore)}.`,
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
