-- Rent Manager — landlord approval gate
-- Varun (admin) approves every landlord account. A registered but
-- unapproved landlord can do nothing: no setup wizard, no rooms,
-- no data access. Enforced in the database (RLS + RPC checks),
-- not just hidden buttons in the app.
--
-- Prerequisites: 20261221_rls_owner_scoping.sql and
-- 20261221_tenant_portal.sql (+ pgcrypto search-path fix).
-- Tenant portal RPCs (get_tenant_portal, submit_payment_claim,
-- raise_maintenance_request) are token-based and unchanged, so
-- tenants of approved landlords keep working.
--
-- Existing users are backfilled as APPROVED so nobody already using
-- the app loses access; the owner of existing building/unit data
-- becomes admin. New sign-ups start 'pending' via trigger.

begin;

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

-- ------------------------------------- gate landlord data tables
-- Same policies as before, plus: caller must be an approved landlord.
drop policy if exists "owner full access" on public.building;
drop policy if exists "owner full access" on public.unit;
drop policy if exists "owner full access" on public.tenant;
drop policy if exists "owner full access" on public.rent_entry;
drop policy if exists "owner full access" on public.payment;

create policy "owner full access" on public.building for all to authenticated
  using (owner_id = (select auth.uid()) and public.is_approved_landlord())
  with check (owner_id = (select auth.uid()) and public.is_approved_landlord());
create policy "owner full access" on public.unit for all to authenticated
  using (owner_id = (select auth.uid()) and public.is_approved_landlord())
  with check (owner_id = (select auth.uid()) and public.is_approved_landlord());
create policy "owner full access" on public.tenant for all to authenticated
  using (owner_id = (select auth.uid()) and public.is_approved_landlord())
  with check (owner_id = (select auth.uid()) and public.is_approved_landlord()
    and (unit_id is null or exists (select 1 from public.unit u
      where u.id = unit_id and u.owner_id = (select auth.uid()))));
create policy "owner full access" on public.rent_entry for all to authenticated
  using (owner_id = (select auth.uid()) and public.is_approved_landlord())
  with check (owner_id = (select auth.uid()) and public.is_approved_landlord()
    and exists (select 1 from public.tenant t
      where t.id = tenant_id and t.owner_id = (select auth.uid()))
    and (unit_id is null or exists (select 1 from public.unit u
      where u.id = unit_id and u.owner_id = (select auth.uid()))));
create policy "owner full access" on public.payment for all to authenticated
  using (owner_id = (select auth.uid()) and public.is_approved_landlord())
  with check (owner_id = (select auth.uid()) and public.is_approved_landlord()
    and exists (select 1 from public.rent_entry r
      where r.id = rent_entry_id and r.owner_id = (select auth.uid())));

-- Tenant-portal landlord-side policies: same gate. (Tenant/anon
-- still have no table access; their RPCs are unchanged.)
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

-- ------------------------------------- gate landlord-only RPCs
-- Bodies identical to 20261221_tenant_portal.sql except the
-- approval check as the first statement. Tenant RPCs untouched.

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

commit;
