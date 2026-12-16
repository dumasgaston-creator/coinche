-- Migration 0004 : Photo du classement annuel avant soiree (calcul des fleches ↑ ↓)
-- et cache JSON du recap de fin de soiree (M6) pour servir 100 telephones sans surcharge.
-- RLS activee : lecture publique sur donnees publiques non-PII, ecriture STRICTEMENT serveur (service_role).

create table if not exists public.annual_ranking_snapshots (
  tournament_id text primary key,
  school_year text not null default '2026-2027',
  entries_json jsonb not null default '[]'::jsonb,
  captured_at timestamptz not null default now()
);

create index if not exists idx_annual_ranking_snapshots_year
  on public.annual_ranking_snapshots (school_year, captured_at desc);

create table if not exists public.evening_recap_cache (
  tournament_id text primary key,
  school_year text not null default '2026-2027',
  recap_json jsonb not null,
  revision integer not null default 1,
  computed_at timestamptz not null default now()
);

alter table public.annual_ranking_snapshots enable row level security;
alter table public.evening_recap_cache enable row level security;

drop policy if exists "Public read annual ranking snapshots"
  on public.annual_ranking_snapshots;

create policy "Public read annual ranking snapshots"
  on public.annual_ranking_snapshots
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Public read evening recap cache"
  on public.evening_recap_cache;

create policy "Public read evening recap cache"
  on public.evening_recap_cache
  for select
  to anon, authenticated
  using (true);

-- Aucune policy INSERT / UPDATE / DELETE publique sur ces deux tables :
-- la capture du snapshot pre-soiree et la generation du recap JSON sont executees
-- uniquement cote serveur (service_role + requireAdmin / verification serveur).
