-- Claude Usage Monitor: server-only storage for minimal usage snapshots.
-- Run this in your Supabase SQL Editor once.
create table if not exists public.usage_snapshots (
  pairing_hash text primary key,
  status jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.usage_snapshots enable row level security;

-- Intentionally create no anon/authenticated policies. Only the Vercel server
-- function uses the Supabase service-role key, which bypasses RLS.
create index if not exists usage_snapshots_updated_at_idx
  on public.usage_snapshots (updated_at desc);
