-- Rent Manager — owner-scoping RLS migration, AS APPLIED LIVE
-- Project: Building_Management (Supabase), applied 2026-12-21 evening IST
-- by Muse with Varun's authorization, via the Supabase SQL Editor.
--
-- The live schema differs from the repo's supabase/schema.sql:
--   building(id, name, owner_name, owner_phone, upi_id, default_language)
--   unit(id, floor, room_number, default_rent, status)
--   tenant(id, unit_id, name, phone, move_in_date, move_out_date,
--          deposit, monthly_rent, rent_due_day, is_active, created_at)
--   rent_entry(id, tenant_id, unit_id, month, amount_due, status)
--   payment(id, rent_entry_id, amount, paid_on, method, receipt_no,
--           note, created_at)
--   rent_balance view (id, tenant_id, month, amount_due, paid, pending)
-- Live policies before: "owner only", authenticated, qual = true.
-- Row counts before: building 0, unit 36, tenant 1, rent_entry 0,
-- payment 0. First attempt (repo-schema version) rolled back cleanly.
--
-- Verified after: exactly 5 "owner full access" policies
-- (authenticated, owner_id = auth.uid()), 0 unowned rows in all tables.
-- Commit this file to the repo as
-- supabase/migrations/20261221_rls_owner_scoping.sql and update
-- supabase/schema.sql to match the live schema.

begin;
alter table public.building   add column if not exists owner_id uuid;
alter table public.unit       add column if not exists owner_id uuid;
alter table public.tenant     add column if not exists owner_id uuid;
alter table public.rent_entry add column if not exists owner_id uuid;
alter table public.payment    add column if not exists owner_id uuid;
do $$
declare v_user_count integer; v_owner uuid; v_unowned integer;
begin
  select (select count(*) from public.building where owner_id is null)
       + (select count(*) from public.unit where owner_id is null)
       + (select count(*) from public.tenant where owner_id is null)
       + (select count(*) from public.rent_entry where owner_id is null)
       + (select count(*) from public.payment where owner_id is null)
    into v_unowned;
  if v_unowned > 0 then
    select count(*) into v_user_count from auth.users;
    if v_user_count = 1 then
      select id into v_owner from auth.users limit 1;
    else
      raise exception 'Found % rows with no owner and % auth users. Manual backfill needed.', v_unowned, v_user_count;
    end if;
    update public.building   set owner_id = v_owner where owner_id is null;
    update public.unit       set owner_id = v_owner where owner_id is null;
    update public.tenant     set owner_id = v_owner where owner_id is null;
    update public.rent_entry set owner_id = v_owner where owner_id is null;
    update public.payment    set owner_id = v_owner where owner_id is null;
  end if;
end $$;
alter table public.building   alter column owner_id set default auth.uid(), alter column owner_id set not null;
alter table public.unit       alter column owner_id set default auth.uid(), alter column owner_id set not null;
alter table public.tenant     alter column owner_id set default auth.uid(), alter column owner_id set not null;
alter table public.rent_entry alter column owner_id set default auth.uid(), alter column owner_id set not null;
alter table public.payment    alter column owner_id set default auth.uid(), alter column owner_id set not null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname='building_owner_fk') then
    alter table public.building add constraint building_owner_fk foreign key (owner_id) references auth.users(id) on delete cascade; end if;
  if not exists (select 1 from pg_constraint where conname='unit_owner_fk') then
    alter table public.unit add constraint unit_owner_fk foreign key (owner_id) references auth.users(id) on delete cascade; end if;
  if not exists (select 1 from pg_constraint where conname='tenant_owner_fk') then
    alter table public.tenant add constraint tenant_owner_fk foreign key (owner_id) references auth.users(id) on delete cascade; end if;
  if not exists (select 1 from pg_constraint where conname='rent_entry_owner_fk') then
    alter table public.rent_entry add constraint rent_entry_owner_fk foreign key (owner_id) references auth.users(id) on delete cascade; end if;
  if not exists (select 1 from pg_constraint where conname='payment_owner_fk') then
    alter table public.payment add constraint payment_owner_fk foreign key (owner_id) references auth.users(id) on delete cascade; end if;
end $$;
create index if not exists building_owner_idx on public.building(owner_id);
create index if not exists unit_owner_idx on public.unit(owner_id);
create index if not exists tenant_owner_idx on public.tenant(owner_id);
create index if not exists rent_entry_owner_idx on public.rent_entry(owner_id);
create index if not exists payment_owner_idx on public.payment(owner_id);
do $$
begin
  if not exists (select 1 from pg_constraint where conname='unit_owner_floor_room_key') then
    alter table public.unit add constraint unit_owner_floor_room_key unique (owner_id, floor, room_number); end if;
end $$;
alter table public.building enable row level security;
alter table public.unit enable row level security;
alter table public.tenant enable row level security;
alter table public.rent_entry enable row level security;
alter table public.payment enable row level security;
drop policy if exists "owner only" on public.building;
drop policy if exists "owner only" on public.unit;
drop policy if exists "owner only" on public.tenant;
drop policy if exists "owner only" on public.rent_entry;
drop policy if exists "owner only" on public.payment;
drop policy if exists "auth full access" on public.building;
drop policy if exists "auth full access" on public.unit;
drop policy if exists "auth full access" on public.tenant;
drop policy if exists "auth full access" on public.rent_entry;
drop policy if exists "auth full access" on public.payment;
drop policy if exists "owner full access" on public.building;
drop policy if exists "owner full access" on public.unit;
drop policy if exists "owner full access" on public.tenant;
drop policy if exists "owner full access" on public.rent_entry;
drop policy if exists "owner full access" on public.payment;
create policy "owner full access" on public.building for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "owner full access" on public.unit for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "owner full access" on public.tenant for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and (unit_id is null or exists (select 1 from public.unit u where u.id = unit_id and u.owner_id = (select auth.uid()))));
create policy "owner full access" on public.rent_entry for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid())
    and exists (select 1 from public.tenant t where t.id = tenant_id and t.owner_id = (select auth.uid()))
    and (unit_id is null or exists (select 1 from public.unit u where u.id = unit_id and u.owner_id = (select auth.uid()))));
create policy "owner full access" on public.payment for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid())
    and exists (select 1 from public.rent_entry r where r.id = rent_entry_id and r.owner_id = (select auth.uid())));
revoke all on public.building, public.unit, public.tenant, public.rent_entry, public.payment from anon;
grant select, insert, update, delete on public.building, public.unit, public.tenant, public.rent_entry, public.payment to authenticated;
alter view public.rent_balance set (security_invoker = true);
revoke all on public.rent_balance from anon;
grant select on public.rent_balance to authenticated;
commit;
