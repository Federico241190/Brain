-- Collegamenti ai servizi esterni (Outlook, HubSpot...). I token sono cifrati dal server.
create table if not exists public.collegamenti (
  proprietario  text not null default 'federico',
  servizio      text not null,                 -- es. 'microsoft'
  dati          text not null,                 -- token cifrati (AES-256-GCM)
  account       text,                          -- es. l'indirizzo collegato
  aggiornato_il timestamptz not null default now(),
  primary key (proprietario, servizio)
);
alter table public.collegamenti enable row level security;
grant select, insert, update, delete on public.collegamenti to service_role;
