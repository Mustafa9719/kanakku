-- Kanakku database (Supabase / PostgreSQL 15+)
-- Run the whole file in Supabase > SQL Editor. Running it again is safe and keeps your data:
-- do that whenever the app says the database needs an update.
--
-- Design notes (worth reading, these are normal data engineering ideas):
--  * PRIMARY KEY (user_id, id): the phone creates the id, so it can save offline
--    without asking the server for a number.
--  * edited_at  = when YOU changed the row (device clock). Newest edit wins.
--  * updated_at = when the SERVER stored it. Devices ask "what is new since X?".
--  * deleted_at = soft delete. The row stays, so other devices learn it was deleted.
--  * No foreign keys between these tables: rows can arrive in any order from
--    offline devices. The app shows "No account"/"Other" if a link is missing.

create table if not exists public.members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name    text not null
);
-- family: people with the same word here see each other's entries marked "Shared", and nothing else.
-- Empty = this person is alone: sees nobody and is seen by nobody. That is the safe start for everyone new.
alter table public.members add column if not exists family text;

-- Only people listed in "members" can use this database at all.
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members where user_id = auth.uid());
$$;
revoke execute on function public.is_member() from public, anon;
grant execute on function public.is_member() to authenticated;

-- You, and the people in your family.
create or replace function public.family_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select b.user_id from public.members a
  join public.members b on b.user_id = a.user_id or lower(trim(b.family)) = nullif(lower(trim(a.family)), '')
  where a.user_id = auth.uid();
$$;
revoke execute on function public.family_ids() from public, anon;
grant execute on function public.family_ids() to authenticated;

create table if not exists public.accounts (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null,
  type text not null default 'bank'
    check (type in ('cash','bank','wallet','card','deposit','investment','loan')),
  sort int not null default 0,
  hidden boolean not null default false,
  edited_at timestamptz not null, updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz, primary key (user_id, id));

create table if not exists public.categories (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null,
  icon text not null default 'tag',
  grp text not null default 'Other',
  nature text not null default 'want'
    check (nature in ('need','want','saving','debt','income')),
  outside_cap boolean not null default false,
  budget numeric(14,2),
  sort int not null default 0,
  hidden boolean not null default false,
  edited_at timestamptz not null, updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz, primary key (user_id, id));

create table if not exists public.transactions (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  kind text not null check (kind in
    ('expense','income','transfer','person_out','person_in','adjustment','opening','settle')),
  amount numeric(14,2) not null,      -- positive; adjustment/opening/settle may be negative
  date date not null,
  account_id text, to_account_id text, category_id text,
  cat_label text,                     -- category name, so a shared entry reads well for the other person
  person text, tag text, note text,
  shared boolean not null default false,
  flag text,                          -- why this entry needs checking (null = fine)
  src text,                           -- 'mm' = imported from Money Manager, 'mm-edited' = then changed here
  edited_at timestamptz not null, updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz, primary key (user_id, id));

create table if not exists public.recurring (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null, kind text not null, amount numeric(14,2) not null,
  account_id text, to_account_id text, category_id text, person text,
  freq text not null check (freq in ('once','weekly','monthly','quarterly','yearly')),
  start date not null, auto boolean not null default false, shared boolean not null default false,
  edited_at timestamptz not null, updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz, primary key (user_id, id));

create table if not exists public.goals (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null, target numeric(14,2) not null default 0, by_date date, sort int not null default 0,
  edited_at timestamptz not null, updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz, primary key (user_id, id));

create table if not exists public.goal_entries (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  goal_id text not null, amount numeric(14,2) not null, date date not null, note text,
  edited_at timestamptz not null, updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz, primary key (user_id, id));

create table if not exists public.prefs (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null default 'main',
  cap numeric(14,2), people_from date, mm_version int,
  plan_income numeric(14,2), plan_spend numeric(14,2),
  edited_at timestamptz not null, updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz, primary key (user_id, id));

-- For databases made with an earlier version of this file
alter table public.prefs add column if not exists mm_version int, add column if not exists plan_income numeric(14,2), add column if not exists plan_spend numeric(14,2);

-- The database checks the data too, so a mistake in the app can't store nonsense.
alter table public.transactions drop constraint if exists amount_ok, drop constraint if exists transfer_ok, drop constraint if exists text_ok, drop constraint if exists date_ok;
alter table public.transactions
  add constraint amount_ok check (amount >= 0 or kind in ('adjustment','opening','settle')),
  add constraint transfer_ok check (kind <> 'transfer' or account_id is distinct from to_account_id),
  add constraint text_ok check (length(note) <= 1000 and length(person) <= 100 and length(tag) <= 100),
  add constraint date_ok check (date between '2000-01-01' and '2100-12-31');
alter table public.recurring drop constraint if exists freq_ok, drop constraint if exists recurring_freq_check;
alter table public.recurring add constraint freq_ok check (freq in ('once','weekly','monthly','quarterly','yearly') and amount >= 0);

-- History: the previous version of every changed entry, and every edit that lost to a newer one.
-- Nothing is ever silently lost. Look here in the SQL editor; the app itself cannot read or change it.
create table if not exists public.entry_history (
  id bigint generated always as identity primary key,
  saved_at timestamptz not null default clock_timestamp(),
  user_id uuid not null, entry_id text not null,
  why text not null check (why in ('replaced','arrived late')),
  entry jsonb not null);
create index if not exists entry_history_entry on public.entry_history (user_id, entry_id, id);
alter table public.entry_history enable row level security;
revoke all on public.entry_history from anon, authenticated;

-- Newest edit wins. An older edit that arrives late is ignored.
create or replace function public.keep_newest() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.edited_at > now() + interval '5 minutes' then new.edited_at := now(); end if;  -- wrong device clock
  if tg_op = 'UPDATE' then
    if new.edited_at < old.edited_at then
      if tg_table_name = 'transactions' then
        insert into public.entry_history (user_id, entry_id, why, entry) values (old.user_id, old.id, 'arrived late', to_jsonb(new));
      end if;
      return null;
    end if;
    if tg_table_name = 'transactions' and to_jsonb(new) - '{edited_at,updated_at}'::text[] is distinct from to_jsonb(old) - '{edited_at,updated_at}'::text[] then
      insert into public.entry_history (user_id, entry_id, why, entry) values (old.user_id, old.id, 'replaced', to_jsonb(old));
    end if;
  end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;
revoke execute on function public.keep_newest() from public, anon, authenticated;

-- Same trigger, index, privacy rule and permissions on every table.
do $$
declare t text;
begin
  foreach t in array array['accounts','categories','transactions','recurring','goals','goal_entries','prefs'] loop
    execute format('drop trigger if exists keep_newest on public.%I', t);
    execute format('create trigger keep_newest before insert or update on public.%I
                    for each row execute function public.keep_newest()', t);
    execute format('create index if not exists %I on public.%I (user_id, updated_at, id)', t || '_changes', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all to authenticated
                    using (user_id = (select auth.uid()) and (select public.is_member()))
                    with check (user_id = (select auth.uid()) and (select public.is_member()))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
  end loop;
end $$;

-- People in the same family can READ (never change) entries marked as shared.
drop policy if exists "shared entries" on public.transactions;
create policy "shared entries" on public.transactions for select to authenticated
  using (shared and user_id in (select public.family_ids()));
drop index if exists public.transactions_shared;
create index if not exists transactions_shared_live on public.transactions (id) where shared and deleted_at is null;
create index if not exists transactions_by_date on public.transactions (user_id, date);

-- One small answer to "did anything change?", so open devices can ask every few seconds.
create or replace function public.sync_state() returns jsonb
language sql stable security invoker set search_path = '' as $$
  with me as (select auth.uid() as id)
  select jsonb_build_object(
    'mine', (select jsonb_agg(jsonb_build_array(n, newest)) from (
        select count(*) n, max(updated_at) newest from public.accounts,     me where user_id = me.id union all
        select count(*), max(updated_at) from public.categories,   me where user_id = me.id union all
        select count(*), max(updated_at) from public.transactions, me where user_id = me.id union all
        select count(*), max(updated_at) from public.recurring,    me where user_id = me.id union all
        select count(*), max(updated_at) from public.goals,        me where user_id = me.id union all
        select count(*), max(updated_at) from public.goal_entries, me where user_id = me.id union all
        select count(*), max(updated_at) from public.prefs,        me where user_id = me.id) x),
    'shared', (select jsonb_build_array(count(*), max(updated_at)) from public.transactions, me
               where shared and deleted_at is null and user_id <> me.id),
    'members', (select count(*) from public.members))
$$;
revoke execute on function public.sync_state() from public, anon;
grant execute on function public.sync_state() to authenticated;

alter table public.members enable row level security;
drop policy if exists "members see members" on public.members;
create policy "members see members" on public.members for select to authenticated
  using (user_id in (select public.family_ids()));
revoke all on public.members from anon, authenticated;
grant select on public.members to authenticated;

-- Report views for SQL practice and Power BI. security_invoker keeps the privacy rules.
create or replace view public.v_spending with (security_invoker = true) as
  select t.user_id, date_trunc('month', t.date)::date as month, t.date, t.amount,
         coalesce(c.name, t.cat_label, 'Other') as category, coalesce(c.grp, 'Other') as grp,
         coalesce(c.nature, 'want') as nature, (coalesce(c.outside_cap, false) or t.id like 'p:%'              -- 'p:' = planned big cost, paid with its button
           or exists (select 1 from public.recurring r where r.user_id = t.user_id and r.kind = 'expense' and r.freq in ('once','quarterly','yearly')
                      and lower(trim(r.name)) = lower(trim(t.tag)))) as outside_cap,     -- or an entry marked with the name of a planned cost
         t.note, t.tag
  from public.transactions t
  left join public.categories c on c.user_id = t.user_id and c.id = t.category_id
  where t.kind = 'expense' and t.deleted_at is null and coalesce(c.nature, 'want') in ('need','want');

create or replace view public.v_monthly with (security_invoker = true) as
  select user_id, month,
         sum(amount) as spent,
         sum(amount) filter (where nature = 'need') as needs,
         sum(amount) filter (where nature = 'want') as wants,
         sum(amount) filter (where not outside_cap) as inside_limit
  from public.v_spending group by user_id, month;

-- Balance of every account, worked out from all entries (the app does the same sum on the device).
create or replace view public.v_balances with (security_invoker = true) as
  select a.user_id, a.id as account_id, a.name, a.type, coalesce(sum(m.change), 0)::numeric(14,2) as balance
  from public.accounts a
  left join lateral (
    select case when t.kind in ('expense','person_out','transfer') then -t.amount
                when t.kind in ('income','person_in','adjustment','opening') then t.amount else 0 end as change
    from public.transactions t where t.user_id = a.user_id and t.account_id = a.id and t.deleted_at is null
    union all
    select t.amount from public.transactions t
    where t.user_id = a.user_id and t.to_account_id = a.id and t.kind = 'transfer' and t.deleted_at is null) m on true
  where a.deleted_at is null
  group by a.user_id, a.id, a.name, a.type;

revoke all on public.v_spending, public.v_monthly, public.v_balances from anon;
grant select on public.v_spending, public.v_monthly, public.v_balances to authenticated;

-- ADD A PERSON. First make the login: Authentication > Users > Add user. Then run one of these with the right email.
--
-- You and your partner (same family word: you see each other's Shared entries):
--   insert into public.members (user_id, name, family)
--   select id, case email when 'you@example.com' then 'Your name' else 'Partner name' end, 'home'
--   from auth.users where email in ('you@example.com', 'partner@example.com')
--   on conflict (user_id) do update set name = excluded.name, family = excluded.family;
--
-- Someone else, completely apart (no family word):
--   insert into public.members (user_id, name, family)
--   select id, 'Friend', null from auth.users where email = 'friend@example.com'
--   on conflict (user_id) do update set name = excluded.name, family = excluded.family;
--
-- The owner of this Supabase project can always read every row here in the dashboard. Tell the people you add.
-- Take a person's access away again (their rows stay):
--   delete from public.members where user_id = (select id from auth.users where email = 'friend@example.com');
