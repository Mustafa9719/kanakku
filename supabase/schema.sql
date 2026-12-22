-- Kanakku database (Supabase / PostgreSQL 15+)
-- Run the whole file once in Supabase > SQL Editor. Running it again is safe.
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

-- Only people listed in "members" can use this database at all.
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members where user_id = auth.uid());
$$;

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

-- Newest edit wins. An older edit that arrives late is ignored.
create or replace function public.keep_newest() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.edited_at > now() + interval '5 minutes' then new.edited_at := now(); end if;  -- wrong device clock
  if tg_op = 'UPDATE' and new.edited_at < old.edited_at then return null; end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;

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

-- The other member can READ (never change) entries marked as shared.
drop policy if exists "shared entries" on public.transactions;
create policy "shared entries" on public.transactions for select to authenticated
  using (shared and (select public.is_member()));
create index if not exists transactions_shared on public.transactions (updated_at) where shared;

alter table public.members enable row level security;
drop policy if exists "members see members" on public.members;
create policy "members see members" on public.members for select to authenticated
  using ((select public.is_member()));
revoke all on public.members from anon, authenticated;
grant select on public.members to authenticated;

-- Report views for SQL practice and Power BI. security_invoker keeps the privacy rules.
create or replace view public.v_spending with (security_invoker = true) as
  select t.user_id, date_trunc('month', t.date)::date as month, t.date, t.amount,
         coalesce(c.name, 'Other') as category, coalesce(c.grp, 'Other') as grp,
         coalesce(c.nature, 'want') as nature, (coalesce(c.outside_cap, false) or t.id like 'p:%') as outside_cap,   -- 'p:' = planned big cost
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

revoke all on public.v_spending, public.v_monthly from anon;
grant select on public.v_spending, public.v_monthly to authenticated;

-- AFTER you add the two users (Authentication > Users > Add user), run this once,
-- with your own emails and names:
--
-- insert into public.members (user_id, name)
-- select id, case email when 'you@example.com' then 'Your name' else 'Partner name' end
-- from auth.users where email in ('you@example.com', 'partner@example.com')
-- on conflict (user_id) do update set name = excluded.name;
