-- Archivio Persone di FIM: famiglia, amici, clienti, colleghi. Privato: non va in HubSpot.
create table if not exists public.persone (id bigint generated always as identity primary key, proprietario text not null default 'federico', nome text not null, alias text not null default '', gruppo text not null default 'altro' check (gruppo in ('famiglia','amici','clienti','lavoro','altro')), relazione text not null default '', azienda_id text, azienda text, compleanno text check (compleanno ~ '^[0-9]{2}-[0-9]{2}$'), anno_nascita int, attivo boolean not null default true, creato_il timestamptz not null default now());
create index if not exists persone_prop on public.persone (proprietario, gruppo, nome);
create table if not exists public.note_persone (id bigint generated always as identity primary key, proprietario text not null default 'federico', persona_id bigint not null references public.persone(id) on delete cascade, tipo text not null default 'episodio' check (tipo in ('episodio','passione','info','ricorrenza')), testo text not null, quando date not null default current_date, ricorrenza text check (ricorrenza ~ '^[0-9]{2}-[0-9]{2}$'), attivo boolean not null default true, creato_il timestamptz not null default now());
create index if not exists note_persone_persona on public.note_persone (proprietario, persona_id, quando desc);
alter table public.persone enable row level security;
alter table public.note_persone enable row level security;
grant select, insert, update, delete on public.persone, public.note_persone to service_role;
