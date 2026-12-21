-- Memoria di FIM. Da lanciare una volta nello SQL Editor di Supabase.

create table if not exists public.memorie (
  id          bigint generated always as identity primary key,
  proprietario text not null default 'federico',      -- predisposto per più clienti
  tipo        text not null default 'fatto',          -- fatto, preferenza, decisione, promemoria, riassunto
  contenuto   text not null,
  fonte       text not null default 'voce',           -- voce, chiamata, briefing, manuale
  rif         text,                                   -- es. id della conversazione ElevenLabs
  attiva      boolean not null default true,          -- "dimenticare" = disattivare
  creato_il   timestamptz not null default now()
);

create index if not exists memorie_prop_data on public.memorie (proprietario, creato_il desc);
create unique index if not exists memorie_rif_unico on public.memorie (proprietario, tipo, rif) where rif is not null;

-- Nessun accesso pubblico: legge e scrive solo il server di Brain con la chiave segreta.
alter table public.memorie enable row level security;

-- Senza "Grant API access" automatico: il permesso va dato solo al server.
grant select, insert, update on public.memorie to service_role;
