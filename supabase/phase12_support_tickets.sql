-- Phase 12 — support tickets
-- Run once in the Supabase SQL editor.
-- Coaches and trainees file a short message. Admins read and close them.

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  message text not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid references public.profiles(id) on delete set null,
  constraint support_tickets_message_len check (char_length(btrim(message)) between 1 and 2000)
);

create index if not exists idx_support_tickets_status_created
  on public.support_tickets (status, created_at desc);

alter table public.support_tickets enable row level security;

drop policy if exists "support tickets insert own" on public.support_tickets;
create policy "support tickets insert own"
  on public.support_tickets for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "support tickets read own" on public.support_tickets;
create policy "support tickets read own"
  on public.support_tickets for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists "support tickets admin update" on public.support_tickets;
create policy "support tickets admin update"
  on public.support_tickets for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());
