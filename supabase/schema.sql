-- Rent Manager — fresh-install schema (multi-landlord, owner-isolated)
-- Run once in Supabase SQL Editor on a NEW project.
-- Existing project? Run the files in supabase/migrations/ in date order
-- instead. Do NOT run this on the live Building_Management project.
--
-- Every landlord row carries owner_id = their auth user id (filled by
-- default auth.uid()); RLS restricts each landlord to their own rows.
-- Tenants have no login: a private link token authorizes narrow RPCs.
-- Landlords need admin approval (landlord_profile) before any
-- data access; see bootstrap note near landlord_profile below.

create extension if not exists pgcrypto;

create table building (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null, owner_name text, owner_phone text, upi_id text,
  default_language text default 'en'            -- 'en' | 'te' | 'kn'
);

create table unit (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  floor int not null,
  room_number int not null,
  default_rent int not null,                    -- whole rupees
  status text not null default 'vacant',        -- 'vacant' | 'occupied'
  unique (owner_id, floor, room_number)
);

create table tenant (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  unit_id uuid references unit(id),
  name text not null, phone text,
  move_in_date date, move_out_date date,
  deposit int default 0,
  monthly_rent int not null,
  rent_due_day int default 5,
  is_active boolean default true                -- never delete; false on move-out
);

create table rent_entry (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tenant_id uuid references tenant(id),
  unit_id uuid references unit(id),
  month text not null,                          -- '2026-12'
  amount_due int not null,
  status text not null default 'pending',       -- 'pending' | 'partial' | 'paid'
  unique (tenant_id, month)
);

create table payment (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  rent_entry_id uuid references rent_entry(id),
  amount int not null,
  paid_on date default current_date,
  method text,                                  -- 'cash' | 'upi' | 'bank'
  receipt_no serial,
  note text
);

create index building_owner_idx on building(owner_id);
create index unit_owner_idx on unit(owner_id);
create index tenant_owner_idx on tenant(owner_id);
create index rent_entry_owner_idx on rent_entry(owner_id);
create index payment_owner_idx on payment(owner_id);

create view rent_balance with (security_invoker = true) as
select r.id, r.tenant_id, r.month, r.amount_due,
       coalesce(sum(p.amount), 0) as paid,
       r.amount_due - coalesce(sum(p.amount), 0) as pending
from rent_entry r left join payment p on p.rent_entry_id = r.id
group by r.id;

-- ---------------------------------------------------------- profile
create table if not exists public.landlord_profile (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  email        text,
  display_name text,
  status       text not null default 'pending'
               check (status in ('pending', 'approved', 'rejected')),
  is_admin     boolean not null default false,
  created_at   timestamptz not null default now(),
  approved_at  timestamptz
);

-- Helpers used by policies below. Security definer so they can read
-- landlord_profile without RLS recursion.
create or replace function public.is_approved_landlord()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.landlord_profile
    where user_id = auth.uid()
      and (status = 'approved' or is_admin)
  );
$$;
revoke all on function public.is_approved_landlord() from public, anon;
grant execute on function public.is_approved_landlord() to authenticated;

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.landlord_profile
    where user_id = auth.uid() and is_admin
  );
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- New sign-up -> pending profile, automatically.
create or replace function public.handle_new_landlord()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  insert into public.landlord_profile (user_id, email, display_name)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data ->> 'display_name',
                   new.raw_user_meta_data ->> 'full_name',
                   new.raw_user_meta_data ->> 'name'))
  on conflict (user_id) do nothing;
  return new;
end;
$$;
revoke all on function public.handle_new_landlord() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_landlord on auth.users;
create trigger on_auth_user_created_landlord
  after insert on auth.users
  for each row execute function public.handle_new_landlord();

-- Stamp approved_at when status becomes approved.
create or replace function public.landlord_profile_stamp()
returns trigger
language plpgsql set search_path = public, pg_temp
as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    new.approved_at = now();
  end if;
  return new;
end;
$$;
drop trigger if exists landlord_profile_stamp on public.landlord_profile;
create trigger landlord_profile_stamp
  before update on public.landlord_profile
  for each row execute function public.landlord_profile_stamp();

-- Backfill: existing users keep access (approved). The owner of
-- existing building/unit data becomes admin (Varun) — derived from
-- data, no hardcoded email. Guarded so re-running never re-promotes
-- someone after an admin already exists.
insert into public.landlord_profile
  (user_id, email, display_name, status, approved_at)
select u.id, u.email,
       coalesce(u.raw_user_meta_data ->> 'display_name',
                u.raw_user_meta_data ->> 'full_name',
                u.raw_user_meta_data ->> 'name'),
       'approved', now()
from auth.users u
on conflict (user_id) do nothing;

update public.landlord_profile
   set is_admin = true, status = 'approved',
       approved_at = coalesce(approved_at, now())
 where user_id in (
         select owner_id from public.unit
         union
         select owner_id from public.building
       )
   and not exists (select 1 from public.landlord_profile where is_admin);

-- Profile RLS: see own row; admin sees all and approves/rejects
-- others (never own row, so admin cannot demote/stop self).
-- No client insert/delete: rows come from the sign-up trigger only.
alter table public.landlord_profile enable row level security;

drop policy if exists "own or admin read" on public.landlord_profile;
drop policy if exists "admin update others" on public.landlord_profile;

create policy "own or admin read" on public.landlord_profile
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());
create policy "admin update others" on public.landlord_profile
  for update to authenticated
  using (public.is_admin() and user_id <> (select auth.uid()))
  with check (public.is_admin() and user_id <> (select auth.uid()));

revoke all on public.landlord_profile from anon;
revoke insert, delete on public.landlord_profile from authenticated;
grant select on public.landlord_profile to authenticated;
grant update (status, is_admin) on public.landlord_profile to authenticated;

-- Fresh install bootstrap: the first landlord to sign up starts
-- 'pending' and nobody is admin yet. After that first sign-up, run
-- once in the SQL Editor (with that landlord's email):
--   update public.landlord_profile
--      set status = 'approved', is_admin = true, approved_at = now()
--    where email = 'you@example.com';
-- On the live project this is unnecessary: the approval migration
-- backfills the existing data owner as approved admin.

alter table building   enable row level security;
alter table unit       enable row level security;
alter table tenant     enable row level security;
alter table rent_entry enable row level security;
alter table payment    enable row level security;

-- Owner-scoped AND approval-gated: an unapproved landlord sees and
-- can change nothing, even with a valid login.
create policy "owner full access" on building for all to authenticated
  using (owner_id = (select auth.uid()) and public.is_approved_landlord())
  with check (owner_id = (select auth.uid()) and public.is_approved_landlord());
create policy "owner full access" on unit for all to authenticated
  using (owner_id = (select auth.uid()) and public.is_approved_landlord())
  with check (owner_id = (select auth.uid()) and public.is_approved_landlord());
create policy "owner full access" on tenant for all to authenticated
  using (owner_id = (select auth.uid()) and public.is_approved_landlord())
  with check (owner_id = (select auth.uid()) and public.is_approved_landlord()
    and (unit_id is null or exists (select 1 from unit u
      where u.id = unit_id and u.owner_id = (select auth.uid()))));
create policy "owner full access" on rent_entry for all to authenticated
  using (owner_id = (select auth.uid()) and public.is_approved_landlord())
  with check (owner_id = (select auth.uid()) and public.is_approved_landlord()
    and exists (select 1 from tenant t
      where t.id = tenant_id and t.owner_id = (select auth.uid()))
    and (unit_id is null or exists (select 1 from unit u
      where u.id = unit_id and u.owner_id = (select auth.uid()))));
create policy "owner full access" on payment for all to authenticated
  using (owner_id = (select auth.uid()) and public.is_approved_landlord())
  with check (owner_id = (select auth.uid()) and public.is_approved_landlord()
    and exists (select 1 from rent_entry r
      where r.id = rent_entry_id and r.owner_id = (select auth.uid())));

revoke all on building, unit, tenant, rent_entry, payment from anon;
grant select, insert, update, delete
  on building, unit, tenant, rent_entry, payment to authenticated;
revoke all on rent_balance from anon;
grant select on rent_balance to authenticated;

-- ===== tenant portal + money-loop RPCs (same as migration) =====
-- Rent Manager — tenant portal + money loop RPCs
-- Prerequisite: 20261221_rls_owner_scoping.sql (owner_id everywhere).
-- Tenant has no login and no table access: a private link token
-- (only its SHA-256 hash is stored) authorizes narrow RPCs.
-- Money status changes only when the landlord confirms a claim.


create extension if not exists pgcrypto;

create table if not exists public.tenant_portal_access (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid()
               references auth.users (id) on delete cascade,
  tenant_id    uuid not null references public.tenant (id) on delete cascade,
  token_hash   text not null unique,
  expires_at   timestamptz not null default now() + interval '180 days',
  revoked_at   timestamptz,
  last_used_at timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists tenant_portal_tenant_idx
  on public.tenant_portal_access (tenant_id);
create index if not exists tenant_portal_owner_idx
  on public.tenant_portal_access (owner_id);

create table if not exists public.payment_claim (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null references auth.users (id) on delete cascade,
  tenant_id        uuid not null references public.tenant (id) on delete cascade,
  rent_entry_id    uuid references public.rent_entry (id) on delete set null,
  amount           int not null check (amount > 0 and amount <= 1000000),
  method           text not null default 'upi'
                   check (method in ('cash', 'upi', 'bank')),
  paid_on          date not null default current_date,
  note             text check (char_length(coalesce(note, '')) <= 500),
  status           text not null default 'pending'
                   check (status in ('pending', 'confirmed', 'rejected')),
  payment_id       uuid unique references public.payment (id) on delete set null,
  reviewed_at      timestamptz,
  rejection_reason text check (char_length(coalesce(rejection_reason, '')) <= 500),
  idempotency_key  text not null,
  created_at       timestamptz not null default now(),
  unique (tenant_id, idempotency_key)
);
create index if not exists payment_claim_owner_status_idx
  on public.payment_claim (owner_id, status, created_at desc);
create index if not exists payment_claim_tenant_idx
  on public.payment_claim (tenant_id, created_at desc);

create table if not exists public.maintenance_request (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references auth.users (id) on delete cascade,
  tenant_id     uuid not null references public.tenant (id) on delete cascade,
  unit_id       uuid references public.unit (id) on delete set null,
  category      text not null
                check (category in ('plumbing', 'electrical', 'cleaning',
                                    'appliance', 'other')),
  description   text check (char_length(coalesce(description, '')) <= 1000),
  status        text not null default 'open'
                check (status in ('open', 'in_progress', 'resolved', 'closed')),
  landlord_note text check (char_length(coalesce(landlord_note, '')) <= 500),
  created_at    timestamptz not null default now(),
  resolved_at   timestamptz
);
create index if not exists maintenance_owner_status_idx
  on public.maintenance_request (owner_id, status, created_at desc);
create index if not exists maintenance_tenant_idx
  on public.maintenance_request (tenant_id, created_at desc);

-- RLS: landlord reads own rows; claim review only via RPC;
-- tenant/anon get no table access at all.
alter table public.tenant_portal_access enable row level security;
alter table public.payment_claim        enable row level security;
alter table public.maintenance_request  enable row level security;

drop policy if exists "owner read"   on public.tenant_portal_access;
drop policy if exists "owner read"   on public.payment_claim;
drop policy if exists "owner read"   on public.maintenance_request;
drop policy if exists "owner update" on public.maintenance_request;

create policy "owner read" on public.tenant_portal_access
  for select to authenticated
  using (owner_id = (select auth.uid()) and public.is_approved_landlord());
create policy "owner read" on public.payment_claim
  for select to authenticated
  using (owner_id = (select auth.uid()) and public.is_approved_landlord());
create policy "owner read" on public.maintenance_request
  for select to authenticated
  using (owner_id = (select auth.uid()) and public.is_approved_landlord());
create policy "owner update" on public.maintenance_request
  for update to authenticated
  using (owner_id = (select auth.uid()) and public.is_approved_landlord())
  with check (owner_id = (select auth.uid()) and public.is_approved_landlord());

revoke all on public.tenant_portal_access, public.payment_claim,
              public.maintenance_request from anon;
revoke insert, update, delete on public.payment_claim from authenticated;
grant select on public.tenant_portal_access, public.payment_claim,
                public.maintenance_request to authenticated;
grant update (status, landlord_note, resolved_at)
  on public.maintenance_request to authenticated;

-- ------------------------------------------------------------ helpers
create or replace function public.portal_tenant(p_token text)
returns public.tenant
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_tenant public.tenant;
begin
  if p_token is null or char_length(p_token) < 32 then
    raise exception 'invalid link';
  end if;
  select t.* into v_tenant
  from public.tenant_portal_access a
  join public.tenant t on t.id = a.tenant_id
  where a.token_hash = encode(digest(p_token, 'sha256'), 'hex')
    and a.revoked_at is null and a.expires_at > now() and t.is_active
  limit 1;
  if not found then raise exception 'invalid or expired link'; end if;
  update public.tenant_portal_access set last_used_at = now()
   where token_hash = encode(digest(p_token, 'sha256'), 'hex');
  return v_tenant;
end;
$$;
revoke all on function public.portal_tenant(text) from public, anon, authenticated;

-- Refresh a rent_entry status from its payments.
create or replace function public.refresh_rent_status(p_entry_id uuid)
returns void
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_due int; v_paid int;
begin
  if not public.is_approved_landlord() then
    raise exception 'account not approved';
  end if;
  select amount_due into v_due from public.rent_entry where id = p_entry_id;
  if not found then return; end if;
  select coalesce(sum(amount), 0) into v_paid
    from public.payment where rent_entry_id = p_entry_id;
  update public.rent_entry
     set status = case when v_paid >= v_due then 'paid'
                       when v_paid > 0 then 'partial'
                       else 'pending' end
   where id = p_entry_id;
end;
$$;
revoke all on function public.refresh_rent_status(uuid) from public, anon, authenticated;

-- ------------------------------------------- landlord: monthly dues
-- Idempotent: safe to call on every dashboard load.
create or replace function public.generate_monthly_rent_entries(
  p_month text default to_char(current_date, 'YYYY-MM')
)
returns int
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_count int;
begin
  if not public.is_approved_landlord() then
    raise exception 'account not approved';
  end if;
  if p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid month';
  end if;
  insert into public.rent_entry (owner_id, tenant_id, unit_id, month, amount_due)
  select t.owner_id, t.id, t.unit_id, p_month, t.monthly_rent
  from public.tenant t
  where t.owner_id = auth.uid() and t.is_active and t.monthly_rent > 0
  on conflict (tenant_id, month) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.generate_monthly_rent_entries(text) from public, anon;
grant execute on function public.generate_monthly_rent_entries(text) to authenticated;

-- ---------------------------------------- landlord: manual payment
create or replace function public.record_payment(
  p_rent_entry_id uuid, p_amount int, p_method text,
  p_paid_on date default current_date, p_note text default null
)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_entry public.rent_entry; v_payment public.payment;
begin
  if not public.is_approved_landlord() then
    raise exception 'account not approved';
  end if;
  select * into v_entry from public.rent_entry
   where id = p_rent_entry_id and owner_id = auth.uid() for update;
  if not found then raise exception 'rent entry not found'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000 then
    raise exception 'invalid amount';
  end if;
  if p_method not in ('cash', 'upi', 'bank') then
    raise exception 'invalid method';
  end if;
  insert into public.payment (owner_id, rent_entry_id, amount, paid_on, method, note)
  values (auth.uid(), v_entry.id, p_amount, coalesce(p_paid_on, current_date),
          p_method, nullif(left(coalesce(p_note, ''), 500), ''))
  returning * into v_payment;
  perform public.refresh_rent_status(v_entry.id);
  return jsonb_build_object('payment_id', v_payment.id,
    'receipt_no', v_payment.receipt_no, 'amount', v_payment.amount);
end;
$$;
revoke all on function public.record_payment(uuid, int, text, date, text) from public, anon;
grant execute on function public.record_payment(uuid, int, text, date, text) to authenticated;

-- --------------------------------------------- landlord: tenant link
create or replace function public.generate_tenant_link(p_tenant_id uuid)
returns text
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_token text;
begin
  if not public.is_approved_landlord() then
    raise exception 'account not approved';
  end if;
  if not exists (select 1 from public.tenant
                 where id = p_tenant_id and owner_id = auth.uid()) then
    raise exception 'tenant not found';
  end if;
  update public.tenant_portal_access set revoked_at = now()
   where tenant_id = p_tenant_id and revoked_at is null;
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into public.tenant_portal_access (owner_id, tenant_id, token_hash)
  values (auth.uid(), p_tenant_id, encode(digest(v_token, 'sha256'), 'hex'));
  return v_token;
end;
$$;
revoke all on function public.generate_tenant_link(uuid) from public, anon;
grant execute on function public.generate_tenant_link(uuid) to authenticated;

create or replace function public.revoke_tenant_link(p_tenant_id uuid)
returns void
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
begin
  if not public.is_approved_landlord() then
    raise exception 'account not approved';
  end if;
  update public.tenant_portal_access set revoked_at = now()
   where tenant_id = p_tenant_id and owner_id = auth.uid() and revoked_at is null;
end;
$$;
revoke all on function public.revoke_tenant_link(uuid) from public, anon;
grant execute on function public.revoke_tenant_link(uuid) to authenticated;

-- ------------------------------------------------ tenant portal API
create or replace function public.get_tenant_portal(p_token text)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_tenant public.tenant; v_result jsonb;
begin
  v_tenant := public.portal_tenant(p_token);
  select jsonb_build_object(
    'tenant_name', split_part(v_tenant.name, ' ', 1),
    'room_number', (select room_number from public.unit where id = v_tenant.unit_id),
    'floor', (select floor from public.unit where id = v_tenant.unit_id),
    'building_name', (select name from public.building
                      where owner_id = v_tenant.owner_id limit 1),
    'upi_id', (select upi_id from public.building
               where owner_id = v_tenant.owner_id limit 1),
    'owner_name', (select owner_name from public.building
                   where owner_id = v_tenant.owner_id limit 1),
    'total_pending', coalesce((
      select sum(pending) from public.rent_balance
      where tenant_id = v_tenant.id and pending > 0), 0),
    'current_month', (
      select jsonb_build_object('month', b.month, 'amount_due', b.amount_due,
               'paid', b.paid, 'pending', b.pending)
      from public.rent_balance b
      where b.tenant_id = v_tenant.id
        and b.month = to_char(current_date, 'YYYY-MM')
    ),
    'recent_receipts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'receipt_no', p.receipt_no, 'amount', p.amount,
               'method', p.method, 'paid_on', p.paid_on, 'month', r.month)
             order by p.paid_on desc, p.receipt_no desc)
      from (select pay.* from public.payment pay
            join public.rent_entry re on re.id = pay.rent_entry_id
            where re.tenant_id = v_tenant.id
            order by pay.paid_on desc, pay.receipt_no desc limit 6) p
      join public.rent_entry r on r.id = p.rent_entry_id
    ), '[]'::jsonb),
    'claims', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'amount', c.amount, 'method', c.method,
               'paid_on', c.paid_on, 'status', c.status,
               'rejection_reason', c.rejection_reason,
               'created_at', c.created_at) order by c.created_at desc)
      from (select * from public.payment_claim
            where tenant_id = v_tenant.id
            order by created_at desc limit 6) c
    ), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'category', m.category,
               'description', m.description, 'status', m.status,
               'landlord_note', m.landlord_note,
               'created_at', m.created_at) order by m.created_at desc)
      from (select * from public.maintenance_request
            where tenant_id = v_tenant.id
            order by created_at desc limit 10) m
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.get_tenant_portal(text) from public;
grant execute on function public.get_tenant_portal(text) to anon, authenticated;

create or replace function public.submit_payment_claim(
  p_token text, p_amount int, p_method text, p_paid_on date,
  p_note text, p_idempotency_key text
)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_tenant public.tenant; v_claim public.payment_claim; v_entry uuid;
begin
  v_tenant := public.portal_tenant(p_token);
  if p_amount is null or p_amount <= 0 or p_amount > 1000000 then
    raise exception 'invalid amount';
  end if;
  if p_method not in ('cash', 'upi', 'bank') then
    raise exception 'invalid method';
  end if;
  if p_paid_on is null or p_paid_on > current_date + 1
     or p_paid_on < current_date - 366 then
    raise exception 'invalid date';
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 then
    raise exception 'missing idempotency key';
  end if;
  if (select count(*) from public.payment_claim
      where tenant_id = v_tenant.id and status = 'pending') >= 5 then
    raise exception 'too many pending claims, wait for owner';
  end if;
  -- Attach to the oldest unpaid entry, else current month.
  select b.id into v_entry from public.rent_balance b
   where b.tenant_id = v_tenant.id and b.pending > 0
   order by b.month limit 1;
  if v_entry is null then
    select id into v_entry from public.rent_entry
     where tenant_id = v_tenant.id
       and month = to_char(current_date, 'YYYY-MM') limit 1;
  end if;
  insert into public.payment_claim
    (owner_id, tenant_id, rent_entry_id, amount, method, paid_on, note,
     idempotency_key)
  values
    (v_tenant.owner_id, v_tenant.id, v_entry, p_amount, p_method, p_paid_on,
     nullif(left(coalesce(p_note, ''), 500), ''), p_idempotency_key)
  on conflict (tenant_id, idempotency_key) do update
    set idempotency_key = excluded.idempotency_key
  returning * into v_claim;
  return jsonb_build_object('id', v_claim.id, 'status', v_claim.status,
    'amount', v_claim.amount, 'method', v_claim.method,
    'paid_on', v_claim.paid_on);
end;
$$;
revoke all on function public.submit_payment_claim(text, int, text, date, text, text) from public;
grant execute on function public.submit_payment_claim(text, int, text, date, text, text)
  to anon, authenticated;

create or replace function public.raise_maintenance_request(
  p_token text, p_category text, p_description text
)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_tenant public.tenant; v_request public.maintenance_request;
begin
  v_tenant := public.portal_tenant(p_token);
  if p_category not in ('plumbing', 'electrical', 'cleaning',
                        'appliance', 'other') then
    raise exception 'invalid category';
  end if;
  if (select count(*) from public.maintenance_request
      where tenant_id = v_tenant.id
        and status in ('open', 'in_progress')) >= 10 then
    raise exception 'too many open requests';
  end if;
  insert into public.maintenance_request
    (owner_id, tenant_id, unit_id, category, description)
  values
    (v_tenant.owner_id, v_tenant.id, v_tenant.unit_id, p_category,
     nullif(left(coalesce(p_description, ''), 1000), ''))
  returning * into v_request;
  return jsonb_build_object('id', v_request.id,
    'category', v_request.category, 'status', v_request.status,
    'created_at', v_request.created_at);
end;
$$;
revoke all on function public.raise_maintenance_request(text, text, text) from public;
grant execute on function public.raise_maintenance_request(text, text, text)
  to anon, authenticated;

-- --------------------------------------------- landlord claim review
create or replace function public.confirm_payment_claim(p_claim_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare
  v_claim public.payment_claim;
  v_payment public.payment;
  v_tenant public.tenant;
  v_entry_id uuid;
begin
  if not public.is_approved_landlord() then
    raise exception 'account not approved';
  end if;
  select * into v_claim from public.payment_claim
   where id = p_claim_id and owner_id = auth.uid() for update;
  if not found then raise exception 'claim not found'; end if;
  if v_claim.status = 'confirmed' then
    select * into v_payment from public.payment where id = v_claim.payment_id;
    return jsonb_build_object('status', 'confirmed',
      'payment_id', v_payment.id, 'receipt_no', v_payment.receipt_no,
      'already_confirmed', true);
  end if;
  if v_claim.status <> 'pending' then
    raise exception 'claim already rejected';
  end if;
  v_entry_id := v_claim.rent_entry_id;
  if v_entry_id is null then
    select * into v_tenant from public.tenant where id = v_claim.tenant_id;
    insert into public.rent_entry (owner_id, tenant_id, unit_id, month, amount_due)
    values (auth.uid(), v_tenant.id, v_tenant.unit_id,
            to_char(current_date, 'YYYY-MM'), v_tenant.monthly_rent)
    on conflict (tenant_id, month) do update set month = excluded.month
    returning id into v_entry_id;
  end if;
  insert into public.payment (owner_id, rent_entry_id, amount, paid_on, method, note)
  values (auth.uid(), v_entry_id, v_claim.amount, v_claim.paid_on,
          v_claim.method, coalesce(v_claim.note, 'Confirmed from tenant claim'))
  returning * into v_payment;
  update public.payment_claim
     set status = 'confirmed', payment_id = v_payment.id,
         rent_entry_id = v_entry_id, reviewed_at = now()
   where id = v_claim.id;
  perform public.refresh_rent_status(v_entry_id);
  return jsonb_build_object('status', 'confirmed',
    'payment_id', v_payment.id, 'receipt_no', v_payment.receipt_no,
    'already_confirmed', false);
end;
$$;
revoke all on function public.confirm_payment_claim(uuid) from public, anon;
grant execute on function public.confirm_payment_claim(uuid) to authenticated;

create or replace function public.reject_payment_claim(
  p_claim_id uuid, p_reason text
)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare v_claim public.payment_claim;
begin
  if not public.is_approved_landlord() then
    raise exception 'account not approved';
  end if;
  select * into v_claim from public.payment_claim
   where id = p_claim_id and owner_id = auth.uid() for update;
  if not found then raise exception 'claim not found'; end if;
  if v_claim.status <> 'pending' then
    raise exception 'claim already reviewed';
  end if;
  update public.payment_claim
     set status = 'rejected', reviewed_at = now(),
         rejection_reason = nullif(left(coalesce(p_reason, ''), 500), '')
   where id = v_claim.id
  returning * into v_claim;
  return jsonb_build_object('status', v_claim.status,
    'rejection_reason', v_claim.rejection_reason);
end;
$$;
revoke all on function public.reject_payment_claim(uuid, text) from public, anon;
grant execute on function public.reject_payment_claim(uuid, text) to authenticated;

