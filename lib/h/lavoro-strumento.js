// Strumento "lavoro" per l'agente vocale: numeri, team, catalogo, preventivi, rapportini, verbali.
import { timingSafeEqual } from "node:crypto";
import { hs, euro, OWNER } from "../hubspot.js";
import { numeri, formattaNumeri, checkTeam, formattaTeam, catalogo, TEAM, attivita, formattaAttivita } from "../numeri.js";
import { conFuso, giornoLocale } from "../microsoft.js";
import { salvaMemoria, dbPronto } from "../supabase.js";

function autorizzato(req) {
  const atteso = (process.env.BRAIN_TOOL_SECRET || "").trim();
  const dato = String(req.headers["x-brain-tool"] || "").trim();
  if (!atteso || !dato) return false;
  const a = Buffer.from(dato), b = Buffer.from(atteso);
  return a.length === b.length && timingSafeEqual(a, b);
}
const json = (v, d) => { if (!v) return d; if (typeof v === "object") return v; try { return JSON.parse(v); } catch { return d; } };
const GIORNO = /^\d{4}-\d{2}-\d{2}$/;
function ownerDa(nome) {
  if (!nome) return OWNER;
  if (/^\d+$/.test(String(nome))) return String(nome);
  const n = String(nome).toLowerCase();
  const hit = Object.entries(TEAM).find(([, v]) => v.toLowerCase().startsWith(n) || n.startsWith(v.toLowerCase().split(" ")[0]));
  return hit ? hit[0] : null;
}
async function compito(titolo, scadenza, owner, nota, assoc) {
  const quando = conFuso((GIORNO.test(scadenza) ? scadenza : giornoLocale(1).slice(0, 10)) + "T09:00");
  return hs("POST", "/crm/v3/objects/tasks", {
    properties: { hs_task_subject: titolo, hs_task_body: nota || "", hs_timestamp: quando, hs_task_status: "NOT_STARTED", hs_task_type: "TODO", hubspot_owner_id: owner },
    ...(assoc ? { associations: assoc } : {}),
  });
}
const A = (id, tipo) => ({ to: { id: String(id) }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: tipo }] });

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ esito: "metodo non consentito" });
  if (!autorizzato(req)) return res.status(401).json({ esito: "non autorizzato" });
  const b = req.body || {};
  const az = String(b.azione || "").toLowerCase();
  try {
    if (az === "numeri") {
      const o = b.persona ? ownerDa(b.persona) : null;
      if (b.persona && !o) return res.status(400).json({ esito: "persona non riconosciuta" });
      return res.status(200).json({ esito: "ok", numeri: formattaNumeri(await numeri({ periodo: b.periodo, dal: b.dal, al: b.al, owner: o, fornitore: b.fornitore, tipo: b.tipo_trattativa || b.tipo, origine: b.origine, prodotto: b.prodotto, stato: b.stato, pipeline: b.pipeline })) });
    }
    if (az === "attivita" || az === "appuntamenti" || az === "chiamate") {
      const o = b.persona ? ownerDa(b.persona) : null;
      if (b.persona && !o) return res.status(400).json({ esito: "persona non riconosciuta" });
      return res.status(200).json({ esito: "ok", risultato: formattaAttivita(await attivita({ tipo: az, owner: o, periodo: b.periodo, dal: b.dal, al: b.al, stato: b.stato })) });
    }
    if (az === "team") return res.status(200).json({ esito: "ok", team: formattaTeam(await checkTeam()) });
    if (az === "catalogo") {
      const v = await catalogo(b.testo);
      return res.status(200).json({ esito: v.length ? "ok" : "nessun prodotto trovato", prodotti: v.map((p) => `${p.nome} — ${p.prezzo ? euro(p.prezzo) : "prezzo non in listino"} (${p.frequenza}${p.fornitore ? ", " + p.fornitore : ""}) [id ${p.id}]`).join("\n") });
    }
    if (az === "preventivo") {
      const righe = json(b.righe, []);
      if (!b.azienda_id || !b.titolo || !Array.isArray(righe) || !righe.length) return res.status(400).json({ esito: "servono azienda_id, titolo e righe [{prodotto_id, quantita, prezzo, sconto}]" });
      const deal = await hs("POST", "/crm/v3/objects/deals", {
        properties: {
          dealname: b.titolo, pipeline: "default", dealstage: "qualifiedtobuy", hubspot_owner_id: OWNER,
          ...(b.fornitore ? { fornitore: b.fornitore } : {}), ...(b.tipo_trattativa ? { tipo_trattativa: b.tipo_trattativa } : {}),
          ...(b.origine ? { origine_deal: b.origine } : {}), ...(GIORNO.test(b.chiusura || "") ? { closedate: conFuso(b.chiusura + "T12:00") } : {}),
          ...(b.note ? { description: String(b.note).slice(0, 2000) } : {}),
        },
        associations: [A(b.azienda_id, 5)],
      });
      let totale = 0;
      for (const r of righe) {
        const p = { hs_product_id: String(r.prodotto_id), quantity: String(r.quantita || 1) };
        if (r.prezzo != null && r.prezzo !== "") p.price = String(r.prezzo);
        if (r.sconto) p.hs_discount_percentage = String(r.sconto);
        const li = await hs("POST", "/crm/v3/objects/line_items", { properties: p, associations: [A(deal.id, 20)] });
        const letto = await hs("GET", `/crm/v3/objects/line_items/${li.id}?properties=amount,name`);
        totale += Number(letto.properties.amount || 0);
      }
      await hs("PATCH", `/crm/v3/objects/deals/${deal.id}`, { properties: { amount: String(Math.round(totale * 100) / 100) } });
      return res.status(200).json({ esito: "trattativa creata in fase Qualificato con le righe del preventivo", trattativa_id: deal.id, totale: euro(totale) });
    }
    if (az === "rapportino") {
      if (!b.azienda_id || !b.testo) return res.status(400).json({ esito: "servono azienda_id e testo del rapportino" });
      const assoc = [A(b.azienda_id, 190), ...(b.trattativa_id ? [A(b.trattativa_id, 214)] : [])];
      await hs("POST", "/crm/v3/objects/notes", { properties: { hs_note_body: "Rapportino appuntamento\n\n" + b.testo, hs_timestamp: new Date().toISOString(), hubspot_owner_id: OWNER }, associations: assoc });
      const fatto = ["nota salvata"];
      if (b.trattativa_id && b.nuova_fase) { await hs("PATCH", `/crm/v3/objects/deals/${b.trattativa_id}`, { properties: { dealstage: b.nuova_fase } }); fatto.push("fase aggiornata"); }
      if (b.prossimo_passo) {
        const o = ownerDa(b.owner_prossimo_passo);
        if (!o) return res.status(400).json({ esito: "nota salvata, ma owner del prossimo passo non riconosciuto" });
        await compito(b.prossimo_passo, b.scadenza_prossimo_passo, o, b.testo.slice(0, 500), [A(b.azienda_id, 192), ...(b.trattativa_id ? [A(b.trattativa_id, 216)] : [])]);
        fatto.push("attività di follow-up creata");
      }
      return res.status(200).json({ esito: fatto.join(", ") });
    }
    if (az === "verbale") {
      const azioni = json(b.azioni, []);
      if (!b.titolo || !b.testo) return res.status(400).json({ esito: "servono titolo e testo del verbale" });
      const manca = azioni.filter((x) => !x.owner || !GIORNO.test(x.scadenza || ""));
      if (manca.length) return res.status(400).json({ esito: "ogni azione deve avere owner e scadenza (AAAA-MM-GG): chiedili a Federico", senza: manca.map((x) => x.titolo).join("; ") });
      const creati = [];
      for (const x of azioni) {
        const o = ownerDa(x.owner);
        if (!o) { creati.push(`${x.titolo}: owner "${x.owner}" non riconosciuto`); continue; }
        await compito(x.titolo, x.scadenza, o, "Dal verbale: " + b.titolo);
        creati.push(`${x.titolo} → ${TEAM[o] || x.owner} entro ${x.scadenza}`);
      }
      if (dbPronto()) await salvaMemoria({ tipo: "decisione", contenuto: `Verbale "${b.titolo}" (${giornoLocale(0).slice(0, 10)}): ${String(b.testo).slice(0, 1500)}`, fonte: "verbale" });
      return res.status(200).json({ esito: "verbale salvato in memoria e attività create in HubSpot", azioni: creati.join("\n") || "nessuna azione" });
    }
    return res.status(400).json({ esito: "azione sconosciuta: numeri, attivita, appuntamenti, chiamate, team, catalogo, preventivo, rapportino, verbale" });
  } catch (e) {
    return res.status(500).json({ esito: "errore", dettaglio: String(e.message || e).slice(0, 240) });
  }
}
