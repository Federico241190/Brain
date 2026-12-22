-- Modalità Ascolto: riunioni registrate, trascritte a pezzi e sintetizzate.
create table if not exists public.riunioni (id bigint generated always as identity primary key, proprietario text not null default 'federico', titolo text not null default '', azienda_id text, azienda text, iniziata timestamptz not null default now(), finita timestamptz, stato text not null default 'in_corso' check (stato in ('in_corso','elaborazione','pronta','errore')), sintesi jsonb, testo_sintesi text, errore text, attivo boolean not null default true);
create index if not exists riunioni_prop on public.riunioni (proprietario, iniziata desc);
create table if not exists public.riunioni_pezzi (id bigint generated always as identity primary key, proprietario text not null default 'federico', riunione_id bigint not null references public.riunioni(id) on delete cascade, n int not null, testo text not null default '', creato_il timestamptz not null default now(), unique (riunione_id, n));
alter table public.riunioni enable row level security;
alter table public.riunioni_pezzi enable row level security;
grant select, insert, update, delete on public.riunioni, public.riunioni_pezzi to service_role;
