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

export type LandlordStatus = 'pending' | 'approved' | 'rejected';
export interface LandlordProfile {
  user_id: string; email: string | null; display_name: string | null;
  status: LandlordStatus; is_admin: boolean;
  created_at: string; approved_at: string | null;
}

export type ClaimStatus = 'pending' | 'confirmed' | 'rejected';
export type RequestCategory = 'plumbing' | 'electrical' | 'cleaning' | 'appliance' | 'other';
export type RequestStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface PaymentClaim {
  id: string; tenant_id: string; rent_entry_id: string | null;
  amount: number; method: PayMethod; paid_on: string; note: string | null;
  status: ClaimStatus; payment_id: string | null;
  rejection_reason: string | null; created_at: string;
  tenant?: { name: string; phone: string | null; unit_id: string } | null;
}
export interface MaintenanceRequest {
  id: string; tenant_id: string; unit_id: string | null;
  category: RequestCategory; description: string | null;
  status: RequestStatus; landlord_note: string | null;
  created_at: string; resolved_at: string | null;
  tenant?: { name: string; phone: string | null } | null;
  unit?: { room_number: number; floor: number } | null;
}
export interface TenantPortalData {
  tenant_name: string; room_number: number; floor: number;
  building_name: string | null; upi_id: string | null; owner_name: string | null;
  total_pending: number;
  current_month: { month: string; amount_due: number; paid: number; pending: number } | null;
  recent_receipts: { receipt_no: number; amount: number; method: string; paid_on: string; month: string }[];
  claims: { id: string; amount: number; method: string; paid_on: string; status: ClaimStatus; rejection_reason: string | null; created_at: string }[];
  requests: { id: string; category: RequestCategory; description: string | null; status: RequestStatus; landlord_note: string | null; created_at: string }[];
}
