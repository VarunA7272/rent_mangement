// Mirrors the tables in supabase/schema.sql (snake_case on purpose, so rows map 1:1).
export type Lang = 'en' | 'te' | 'kn';
export type UnitStatus = 'vacant' | 'occupied';
export type RentStatus = 'pending' | 'partial' | 'paid';
export type PayMethod = 'cash' | 'upi' | 'bank';

export interface Building {
  id: string; name: string; owner_name: string | null; owner_phone: string | null;
  upi_id: string | null; default_language: Lang;
}
export interface Unit {
  id: string; floor: number; room_number: number; default_rent: number; status: UnitStatus;
}
export interface Tenant {
  id: string; unit_id: string; name: string; phone: string | null;
  move_in_date: string | null; move_out_date: string | null;
  deposit: number; monthly_rent: number; rent_due_day: number; is_active: boolean;
}
export interface RentEntry {
  id: string; tenant_id: string; unit_id: string; month: string; // '2026-12'
  amount_due: number; status: RentStatus;
}
export interface Payment {
  id: string; rent_entry_id: string; amount: number; paid_on: string;
  method: PayMethod | null; receipt_no: number; note: string | null;
}
export interface RentBalance {
  id: string; tenant_id: string; month: string; amount_due: number; paid: number; pending: number;
}
