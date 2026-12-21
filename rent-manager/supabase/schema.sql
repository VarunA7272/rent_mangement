-- Run this once in Supabase > SQL Editor.

create table building (
  id uuid primary key default gen_random_uuid(),
  name text not null, owner_name text, owner_phone text, upi_id text,
  default_language text default 'en'            -- 'en' | 'te' | 'kn'
);

create table unit (
  id uuid primary key default gen_random_uuid(),
  floor int not null,
  room_number int not null unique,
  default_rent int not null,                    -- whole rupees
  status text not null default 'vacant'         -- 'vacant' | 'occupied'
);

create table tenant (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid references unit(id),
  name text not null, phone text,
  move_in_date date, move_out_date date,
  deposit int default 0,
  monthly_rent int not null,
  rent_due_day int default 5,
  is_active boolean default true                -- never delete tenants; set false on move-out
);

create table rent_entry (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references tenant(id),
  unit_id uuid references unit(id),
  month text not null,                          -- '2026-12'
  amount_due int not null,                      -- copied from tenant.monthly_rent at creation
  status text not null default 'pending',       -- 'pending' | 'partial' | 'paid'
  unique (tenant_id, month)
);

create table payment (
  id uuid primary key default gen_random_uuid(),
  rent_entry_id uuid references rent_entry(id),
  amount int not null,
  paid_on date default current_date,
  method text,                                  -- 'cash' | 'upi' | 'bank'
  receipt_no serial,
  note text
);

create view rent_balance with (security_invoker = true) as
select r.id, r.tenant_id, r.month, r.amount_due,
       coalesce(sum(p.amount), 0) as paid,
       r.amount_due - coalesce(sum(p.amount), 0) as pending
from rent_entry r left join payment p on p.rent_entry_id = r.id
group by r.id;

-- Security: only logged-in users (the owner) can touch anything.
alter table building   enable row level security;
alter table unit       enable row level security;
alter table tenant     enable row level security;
alter table rent_entry enable row level security;
alter table payment    enable row level security;

create policy "owner only" on building   for all to authenticated using (true) with check (true);
create policy "owner only" on unit       for all to authenticated using (true) with check (true);
create policy "owner only" on tenant     for all to authenticated using (true) with check (true);
create policy "owner only" on rent_entry for all to authenticated using (true) with check (true);
create policy "owner only" on payment    for all to authenticated using (true) with check (true);

-- 36 rooms: floors 1-6, rooms 101..606. Change 5000 to the real rent later.
insert into unit (floor, room_number, default_rent)
select f, f * 100 + r, 5000 from generate_series(1, 6) f, generate_series(1, 6) r;
