// Accesso minimo al database Supabase tramite la sua API REST, senza librerie.
// Usa la chiave segreta del server: questo file gira solo nelle funzioni in api/.
//
// Variabili d'ambiente:
//   SUPABASE_URL                  es. https://xxxx.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY     chiave segreta (sb_secret_... o service_role)

export const PROPRIETARIO = (process.env.BRAIN_PROPRIETARIO || "federico").trim();

function config() {
  const url = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!url || !key) return null;
  const headers = { apikey: key, "Content-Type": "application/json" };
  // Le chiavi in formato JWT vanno anche nell'Authorization; le nuove sb_secret_ no.
  if (key.startsWith("eyJ")) headers.Authorization = "Bearer " + key;
  return { url, headers };
}

export function dbPronto() {
  return config() !== null;
}

export async function chiama(percorso, opzioni = {}) {
  const c = config();
  if (!c) throw new Error("Database non configurato");
  const r = await fetch(c.url + "/rest/v1/" + percorso, {
    ...opzioni,
    headers: { ...c.headers, ...(opzioni.headers || {}) },
  });
  if (!r.ok) {
    const t = await r.text().catch(() => "");
    throw new Error("Supabase " + r.status + " " + t.slice(0, 200));
  }
  const testo = await r.text();
  return testo ? JSON.parse(testo) : null;
}

// Ultime memorie attive, dalla più recente
export async function leggiMemorie(limite = 60) {
  return chiama(
    "memorie?select=id,tipo,contenuto,creato_il" +
      "&proprietario=eq." + encodeURIComponent(PROPRIETARIO) +
      "&attiva=is.true&order=creato_il.desc&limit=" + limite
  );
}

export async function cercaMemorie(testo, limite = 15) {
  const q = "*" + String(testo).replace(/[*,()]/g, " ").trim() + "*";
  return chiama(
    "memorie?select=id,tipo,contenuto,creato_il" +
      "&proprietario=eq." + encodeURIComponent(PROPRIETARIO) +
      "&attiva=is.true&contenuto=ilike." + encodeURIComponent(q) +
      "&order=creato_il.desc&limit=" + limite
  );
}

export async function salvaMemoria({ tipo = "fatto", contenuto, fonte = "voce", rif = null }) {
  const righe = await chiama("memorie", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify([{ proprietario: PROPRIETARIO, tipo, contenuto, fonte, rif }]),
  });
  return righe && righe[0];
}

export async function disattivaMemoria(id) {
  await chiama(
    "memorie?id=eq." + Number(id) + "&proprietario=eq." + encodeURIComponent(PROPRIETARIO),
    { method: "PATCH", body: JSON.stringify({ attiva: false }) }
  );
}

// Testo compatto da passare all'agente vocale all'inizio della chiamata
export function formattaMemorie(righe, maxCaratteri = 6000) {
  if (!righe || !righe.length) return "Nessun ricordo salvato finora.";
  const fmt = (d) =>
    new Date(d).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", timeZone: "Europe/Rome" });
  let out = "";
  for (const m of righe) {
    const riga = "- [" + fmt(m.creato_il) + ", " + m.tipo + ", id " + m.id + "] " + m.contenuto + "\n";
    if (out.length + riga.length > maxCaratteri) break;
    out += riga;
  }
  return out.trim();
}

// ---- collegamenti ai servizi esterni ----
export async function leggiCollegamento(servizio) {
  const r = await chiama(
    "collegamenti?select=dati,account,aggiornato_il&proprietario=eq." + encodeURIComponent(PROPRIETARIO) +
      "&servizio=eq." + encodeURIComponent(servizio)
  );
  return r && r[0];
}

export async function salvaCollegamento(servizio, dati, account) {
  await chiama("collegamenti?on_conflict=proprietario,servizio", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify([{ proprietario: PROPRIETARIO, servizio, dati, account, aggiornato_il: new Date().toISOString() }]),
  });
}

export async function eliminaCollegamento(servizio) {
  await chiama(
    "collegamenti?proprietario=eq." + encodeURIComponent(PROPRIETARIO) + "&servizio=eq." + encodeURIComponent(servizio),
    { method: "DELETE" }
  );
}

// ---- dossier clienti: informazioni dette a voce ----
export const CATEGORIE = { studio: "Studio e organizzazione", esigenze: "Esigenze e opportunità", relazione: "Relazione e persone", impegni: "Impegni e promesse" };

export async function salvaFatto({ aziendaId, azienda, categoria, testo, scadenza, notaHubspot }) {
  const r = await chiama("fatti_clienti", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ proprietario: PROPRIETARIO, azienda_id: String(aziendaId), azienda: azienda || "", categoria, testo: String(testo).slice(0, 2000), scadenza: scadenza || null, nota_hubspot: notaHubspot || null }),
  });
  return Array.isArray(r) ? r[0] : r;
}

export async function fattiCliente(aziendaId) {
  return (await chiama(`fatti_clienti?proprietario=eq.${encodeURIComponent(PROPRIETARIO)}&azienda_id=eq.${encodeURIComponent(aziendaId)}&attivo=eq.true&order=creato_il.desc&limit=200`)) || [];
}

export async function impegniAperti(aziendaId) {
  let q = `fatti_clienti?proprietario=eq.${encodeURIComponent(PROPRIETARIO)}&categoria=eq.impegni&stato=eq.aperto&attivo=eq.true&order=scadenza.asc.nullslast&limit=60`;
  if (aziendaId) q += `&azienda_id=eq.${encodeURIComponent(aziendaId)}`;
  return (await chiama(q)) || [];
}

export async function aggiornaFatto(id, campi) {
  return chiama(`fatti_clienti?id=eq.${Number(id)}&proprietario=eq.${encodeURIComponent(PROPRIETARIO)}`, {
    method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(campi),
  });
}
