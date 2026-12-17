-- Phase 13 — ticket replies and unread counts.
-- Run once in the Supabase SQL editor after phase12_support_tickets.sql.

alter table public.support_tickets
  add column if not exists user_last_read_at timestamptz,
  add column if not exists admin_last_read_at timestamptz;

create table if not exists public.support_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now(),
  constraint support_ticket_messages_body_len check (char_length(btrim(body)) between 1 and 2000)
);

create index if not exists idx_support_ticket_messages_ticket
  on public.support_ticket_messages (ticket_id, created_at);

alter table public.support_ticket_messages enable row level security;

insert into public.support_ticket_messages (ticket_id, author_id, body, created_at)
select t.id, t.user_id, t.message, t.created_at
from public.support_tickets t
where not exists (
  select 1 from public.support_ticket_messages m where m.ticket_id = t.id
);

update public.support_tickets
set user_last_read_at = created_at
where user_last_read_at is null;

drop policy if exists "support messages read" on public.support_ticket_messages;
create policy "support messages read"
  on public.support_ticket_messages for select
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.support_tickets t
      where t.id = ticket_id and t.user_id = auth.uid()
    )
  );

drop policy if exists "support messages insert" on public.support_ticket_messages;
create policy "support messages insert"
  on public.support_ticket_messages for insert
  to authenticated
  with check (
    author_id = auth.uid()
    and (
      public.is_admin()
      or exists (
        select 1 from public.support_tickets t
        where t.id = ticket_id and t.user_id = auth.uid()
      )
    )
  );

create or replace function public.support_send_message(p_ticket_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  clean text := btrim(coalesce(p_body, ''));
  owner uuid;
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  if char_length(clean) < 1 or char_length(clean) > 2000 then
    raise exception 'Message must be 1–2000 characters';
  end if;

  select user_id into owner from public.support_tickets where id = p_ticket_id;
  if owner is null then
    raise exception 'Ticket not found';
  end if;
  if owner <> auth.uid() and not public.is_admin() then
    raise exception 'Not allowed';
  end if;

  insert into public.support_ticket_messages (ticket_id, author_id, body)
  values (p_ticket_id, auth.uid(), clean);

  -- A new reply means the issue is still open.
  update public.support_tickets
  set status = 'open',
      closed_at = null,
      closed_by = null
  where id = p_ticket_id;

  if public.is_admin() then
    update public.support_tickets set admin_last_read_at = now() where id = p_ticket_id;
  else
    update public.support_tickets set user_last_read_at = now() where id = p_ticket_id;
  end if;
end;
$$;

create or replace function public.support_mark_read(p_ticket_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  owner uuid;
begin
  if auth.uid() is null then
    return;
  end if;
  select user_id into owner from public.support_tickets where id = p_ticket_id;
  if owner is null then
    return;
  end if;
  if public.is_admin() then
    update public.support_tickets set admin_last_read_at = now() where id = p_ticket_id;
  elsif owner = auth.uid() then
    update public.support_tickets set user_last_read_at = now() where id = p_ticket_id;
  end if;
end;
$$;

create or replace function public.support_unread_count()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
  from public.support_ticket_messages m
  join public.support_tickets t on t.id = m.ticket_id
  where t.status = 'open'
    and (
      (
        public.is_admin()
        and m.author_id = t.user_id
        and m.created_at > coalesce(t.admin_last_read_at, '-infinity'::timestamptz)
      )
      or (
        not public.is_admin()
        and t.user_id = auth.uid()
        and m.author_id <> t.user_id
        and m.created_at > coalesce(t.user_last_read_at, '-infinity'::timestamptz)
      )
    );
$$;

revoke all on function public.support_send_message(uuid, text) from public;
revoke all on function public.support_mark_read(uuid) from public;
revoke all on function public.support_unread_count() from public;
grant execute on function public.support_send_message(uuid, text) to authenticated;
grant execute on function public.support_mark_read(uuid) to authenticated;
grant execute on function public.support_unread_count() to authenticated;
