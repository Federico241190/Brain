-- Dossier clienti di FIM: le informazioni dette a voce, per cliente HubSpot.
-- Da lanciare una volta nello SQL Editor di Supabase.

create table if not exists public.fatti_clienti (
  id           bigint generated always as identity primary key,
  proprietario text not null default 'federico',
  azienda_id   text not null,                         -- id azienda HubSpot
  azienda      text not null default '',              -- nome, per leggibilità
  categoria    text not null check (categoria in ('studio','esigenze','relazione','impegni')),
  testo        text not null,
  scadenza     date,                                  -- solo per impegni e promesse
  stato        text not null default 'aperto',        -- aperto, fatto (per gli impegni)
  nota_hubspot text,                                  -- id della nota copiata in HubSpot
  attivo       boolean not null default true,
  creato_il    timestamptz not null default now()
);

create index if not exists fatti_clienti_azienda on public.fatti_clienti (proprietario, azienda_id, creato_il desc);
create index if not exists fatti_clienti_impegni on public.fatti_clienti (proprietario, categoria, stato, scadenza);

alter table public.fatti_clienti enable row level security;
grant select, insert, update on public.fatti_clienti to service_role;
