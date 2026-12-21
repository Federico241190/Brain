// Collegamento a Microsoft 365 (Outlook) tramite Microsoft Graph, con accesso delegato:
// Federico accede una volta, il server conserva il refresh token cifrato su Supabase.
//
// Variabili d'ambiente:
//   MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET, MICROSOFT_TENANT_ID
//   MICROSOFT_REDIRECT_URI (facoltativa)

import { cifra, decifra } from "./cifra.js";
import { leggiCollegamento, salvaCollegamento } from "./supabase.js";

export const SCOPE = "openid profile email offline_access User.Read Calendars.ReadWrite Mail.ReadWrite Mail.Send";
export const FUSO = "Europe/Rome";

function cfg() {
  const c = {
    id: (process.env.MICROSOFT_CLIENT_ID || "").trim(),
    segreto: (process.env.MICROSOFT_CLIENT_SECRET || "").trim(),
    tenant: (process.env.MICROSOFT_TENANT_ID || "").trim() || "organizations",
    ritorno: (process.env.MICROSOFT_REDIRECT_URI || "https://brain-eight-blond.vercel.app/api/microsoft/ritorno").trim(),
  };
  if (!c.id || !c.segreto) throw new Error("Microsoft non configurato sul server");
  return c;
}

export function msPronto() {
  return !!((process.env.MICROSOFT_CLIENT_ID || "").trim() && (process.env.MICROSOFT_CLIENT_SECRET || "").trim());
}

export function urlAccesso(state) {
  const c = cfg();
  const q = new URLSearchParams({
    client_id: c.id, response_type: "code", redirect_uri: c.ritorno, response_mode: "query",
    scope: SCOPE, state, prompt: "select_account",
  });
  return `https://login.microsoftonline.com/${c.tenant}/oauth2/v2.0/authorize?${q}`;
}

async function token(params) {
  const c = cfg();
  const r = await fetch(`https://login.microsoftonline.com/${c.tenant}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: c.id, client_secret: c.segreto, scope: SCOPE, ...params }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Microsoft: " + (j.error_description || j.error || r.status).toString().split("\r\n")[0]);
  return j;
}

let cache = null; // { access, scade }

async function salva(j, account) {
  await salvaCollegamento("microsoft", cifra({ refresh: j.refresh_token }), account);
  cache = { access: j.access_token, scade: Date.now() + (j.expires_in - 120) * 1000 };
}

export async function scambiaCodice(code) {
  const j = await token({ grant_type: "authorization_code", code, redirect_uri: cfg().ritorno });
  cache = { access: j.access_token, scade: Date.now() + (j.expires_in - 120) * 1000 };
  const me = await graph("GET", "/me?$select=mail,userPrincipalName,displayName");
  await salva(j, me.mail || me.userPrincipalName || null);
  return me;
}

export async function collegato() {
  try { return !!(await leggiCollegamento("microsoft")); } catch { return false; }
}

async function accessToken() {
  if (cache && cache.scade > Date.now()) return cache.access;
  const riga = await leggiCollegamento("microsoft");
  if (!riga) { const e = new Error("Outlook non collegato"); e.scollegato = true; throw e; }
  const { refresh } = decifra(riga.dati);
  const j = await token({ grant_type: "refresh_token", refresh_token: refresh });
  if (j.refresh_token && j.refresh_token !== refresh) await salva(j, riga.account);
  else cache = { access: j.access_token, scade: Date.now() + (j.expires_in - 120) * 1000 };
  return cache.access;
}

export async function graph(metodo, percorso, corpo) {
  const r = await fetch("https://graph.microsoft.com/v1.0" + percorso, {
    method: metodo,
    headers: {
      Authorization: "Bearer " + (await accessToken()),
      Prefer: `outlook.timezone="${FUSO}", outlook.body-content-type="text"`,
      ...(corpo ? { "Content-Type": "application/json" } : {}),
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  if (r.status === 204) return null;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Graph " + r.status + ": " + ((j.error && j.error.message) || ""));
  return j;
}

// ---- calendario ----

// Data/ora locale (Europe/Rome) in formato "YYYY-MM-DDTHH:mm:ss" senza fuso
export function locale(d) {
  const p = new Intl.DateTimeFormat("sv-SE", {
    timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).format(d);
  return p.replace(" ", "T");
}

// Inizio del giorno locale, spostato di n giorni, come stringa locale
export function giornoLocale(n = 0) {
  const oggi = locale(new Date()).slice(0, 10);
  const d = new Date(oggi + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10) + "T00:00:00";
}

export async function eventi(da, a) {
  const q = new URLSearchParams({
    startDateTime: da, endDateTime: a,
    $select: "id,subject,start,end,location,isAllDay,showAs,isCancelled,isOnlineMeeting,organizer,attendees",
    $orderby: "start/dateTime", $top: "60",
  });
  // senza fuso esplicito Graph considera UTC: aggiungo quello di Roma
  q.set("startDateTime", conFuso(da)); q.set("endDateTime", conFuso(a));
  const j = await graph("GET", "/me/calendarView?" + q);
  return (j.value || []).filter((e) => !e.isCancelled).map((e) => ({
    id: e.id,
    titolo: e.subject || "(senza titolo)",
    inizio: e.start.dateTime.slice(0, 16),
    fine: e.end.dateTime.slice(0, 16),
    tuttoIlGiorno: !!e.isAllDay,
    luogo: (e.location && e.location.displayName) || "",
    online: !!e.isOnlineMeeting,
    partecipanti: (e.attendees || []).length,
  }));
}

// "2026-12-22T10:00" (ora di Roma) -> ISO con offset corretto
export function conFuso(localeStr) {
  const s = localeStr.length === 16 ? localeStr + ":00" : localeStr;
  const guess = new Date(s + "Z");
  const off = (new Date(locale(guess) + "Z") - guess) / 60000; // minuti di differenza di Roma da UTC
  const vero = new Date(guess.getTime() - off * 60000);
  return vero.toISOString();
}

export async function creaEvento({ titolo, inizio, fine, luogo }) {
  return graph("POST", "/me/events", {
    subject: titolo,
    start: { dateTime: inizio, timeZone: FUSO },
    end: { dateTime: fine, timeZone: FUSO },
    ...(luogo ? { location: { displayName: luogo } } : {}),
  });
}

export async function spostaEvento(id, inizio, fine) {
  return graph("PATCH", "/me/events/" + encodeURIComponent(id), {
    start: { dateTime: inizio, timeZone: FUSO },
    end: { dateTime: fine, timeZone: FUSO },
  });
}

// Testo compatto per l'agente vocale
export function formattaEventi(lista) {
  if (!lista.length) return "Nessun appuntamento.";
  const giorno = (s) => new Date(s.slice(0, 10) + "T12:00:00Z").toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  let out = "", ultimo = "";
  for (const e of lista) {
    const g = giorno(e.inizio);
    if (g !== ultimo) { out += (out ? "\n" : "") + g + ":\n"; ultimo = g; }
    const ora = e.tuttoIlGiorno ? "tutto il giorno" : e.inizio.slice(11, 16) + "-" + e.fine.slice(11, 16);
    out += `- ${ora} ${e.titolo}${e.luogo ? " (" + e.luogo + ")" : ""}${e.online ? " [online]" : ""}\n`;
  }
  return out.trim();
}

// ---- posta ----

const SEL = "id,subject,from,receivedDateTime,bodyPreview,isRead,importance,hasAttachments,conversationId";
const mappa = (m) => ({
  id: m.id,
  da: (m.from && m.from.emailAddress && (m.from.emailAddress.name || m.from.emailAddress.address)) || "",
  email: (m.from && m.from.emailAddress && m.from.emailAddress.address) || "",
  oggetto: m.subject || "(senza oggetto)",
  ricevuta: locale(new Date(m.receivedDateTime)).slice(0, 16),
  anteprima: (m.bodyPreview || "").replace(/\s+/g, " ").slice(0, 220),
  letta: !!m.isRead,
  importante: m.importance === "high",
  allegati: !!m.hasAttachments,
});

export async function nonLette(max = 15) {
  const q = new URLSearchParams({ $filter: "isRead eq false", $orderby: "receivedDateTime desc", $top: String(max), $select: SEL });
  const [j, f] = await Promise.all([
    graph("GET", "/me/mailFolders/inbox/messages?" + q),
    graph("GET", "/me/mailFolders/inbox?$select=unreadItemCount").catch(() => null),
  ]);
  const mail = (j.value || []).map(mappa);
  return { totale: f ? f.unreadItemCount : mail.length, mail };
}

export async function cercaPosta(testo, max = 10) {
  const q = new URLSearchParams({ $search: '"' + String(testo).replace(/"/g, "") + '"', $top: String(max), $select: SEL });
  const j = await graph("GET", "/me/messages?" + q);
  return (j.value || []).map(mappa).sort((a, b) => (a.ricevuta < b.ricevuta ? 1 : -1));
}

export async function apriPosta(id) {
  const m = await graph("GET", "/me/messages/" + encodeURIComponent(id) + "?$select=subject,from,toRecipients,ccRecipients,receivedDateTime,uniqueBody,body,hasAttachments");
  const testo = ((m.uniqueBody && m.uniqueBody.content) || (m.body && m.body.content) || "").replace(/\n{3,}/g, "\n\n").trim();
  return {
    ...mappa({ ...m, id }),
    a: (m.toRecipients || []).map((r) => r.emailAddress.address).join(", "),
    cc: (m.ccRecipients || []).map((r) => r.emailAddress.address).join(", "),
    testo: testo.slice(0, 4000),
  };
}

export async function creaBozza({ rispostaA, a, oggetto, testo }) {
  if (rispostaA) {
    const d = await graph("POST", "/me/messages/" + encodeURIComponent(rispostaA) + "/createReply", { comment: testo });
    return { id: d.id, a: (d.toRecipients || []).map((r) => r.emailAddress.address).join(", "), oggetto: d.subject };
  }
  const d = await graph("POST", "/me/messages", {
    subject: oggetto,
    body: { contentType: "Text", content: testo },
    toRecipients: String(a).split(/[,;\s]+/).filter(Boolean).map((x) => ({ emailAddress: { address: x } })),
  });
  return { id: d.id, a: (d.toRecipients || []).map((r) => r.emailAddress.address).join(", "), oggetto: d.subject };
}

export async function inviaBozza(id) {
  const d = await graph("GET", "/me/messages/" + encodeURIComponent(id) + "?$select=isDraft,subject,toRecipients");
  if (!d.isDraft) throw new Error("Quel messaggio non è una bozza");
  await graph("POST", "/me/messages/" + encodeURIComponent(id) + "/send");
  return { oggetto: d.subject, a: (d.toRecipients || []).map((r) => r.emailAddress.address).join(", ") };
}

export function formattaPosta(lista, conId = false) {
  if (!lista.length) return "Nessuna mail.";
  return lista.map((m) =>
    `- ${m.ricevuta.slice(5, 10).split("-").reverse().join("/")} ${m.ricevuta.slice(11)} da ${m.da}${m.email && m.email !== m.da ? " <" + m.email + ">" : ""}: "${m.oggetto}"${m.importante ? " [importante]" : ""}${m.allegati ? " [allegati]" : ""} — ${m.anteprima.slice(0, 140)}${conId ? " [id " + m.id + "]" : ""}`
  ).join("\n");
}
