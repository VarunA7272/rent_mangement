import { Injectable, signal } from '@angular/core';
import { createClient, Session, SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase.config';
import { Building, LandlordProfile, LandlordStatus, MaintenanceRequest, Payment, PaymentClaim, PayMethod, RentBalance, Tenant, TenantPortalData, Unit } from './models';

export class TenantSaveError extends Error {
  constructor(
    readonly kind: 'insert' | 'status' | 'rollback',
    message: string,
  ) {
    super(message);
    this.name = 'TenantSaveError';
  }
}

@Injectable({ providedIn: 'root' })
export class SupabaseService {
  readonly client: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  readonly session = signal<Session | null>(null);
  readonly ready: Promise<void>;

  constructor() {
    this.ready = this.client.auth.getSession().then(({ data }) => this.session.set(data.session));
    this.client.auth.onAuthStateChange((_event, session) => this.session.set(session));
  }

  signIn(email: string, password: string) {
    return this.client.auth.signInWithPassword({ email, password });
  }
  signOut() {
    this.setupDone = null;
    this.profileCache = undefined;
    return this.client.auth.signOut();
  }
  signUp(email: string, password: string) {
    return this.client.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } });
  }

  // ---- landlord approval ----
  // Undefined = not checked yet this session; null = no profile row
  // (treated as pending approval, never as approved).
  profileCache: LandlordProfile | null | undefined = undefined;

  async getMyProfile(force = false): Promise<LandlordProfile | null> {
    if (!force && this.profileCache !== undefined) return this.profileCache;
    await this.ready;
    const userId = this.session()?.user.id;
    if (!userId) return null;
    const { data, error } = await this.client.from('landlord_profile')
      .select('*').eq('user_id', userId).maybeSingle();
    if (error) throw error;
    this.profileCache = data as LandlordProfile | null;
    return this.profileCache;
  }

  /** Admin only (RLS returns just the caller's own row for others). */
  async listLandlordProfiles(): Promise<LandlordProfile[]> {
    const { data, error } = await this.client.from('landlord_profile')
      .select('*').order('created_at');
    if (error) throw error;
    return (data ?? []) as LandlordProfile[];
  }

  /** Admin only; RLS also blocks changing your own row. */
  async setLandlordStatus(userId: string, status: LandlordStatus): Promise<void> {
    const { data, error } = await this.client.from('landlord_profile')
      .update({ status }).eq('user_id', userId).select('user_id').maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('Could not update this landlord.');
  }

  async getUnits(): Promise<Unit[]> {
    const { data, error } = await this.client.from('unit').select('*').order('room_number');
    if (error) throw error;
    return (data ?? []) as Unit[];
  }

  async getUnit(id: string): Promise<Unit | null> {
    const { data, error } = await this.client.from('unit').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    return data as Unit | null;
  }

  async getActiveTenants(): Promise<Tenant[]> {
    const { data, error } = await this.client.from('tenant').select('*').eq('is_active', true);
    if (error) throw error;
    return (data ?? []) as Tenant[];
  }

  async getActiveTenantForUnit(unitId: string): Promise<Tenant | null> {
    const { data, error } = await this.client
      .from('tenant')
      .select('*')
      .eq('unit_id', unitId)
      .eq('is_active', true)
      .maybeSingle();
    if (error) throw error;
    return data as Tenant | null;
  }

  async addTenant(tenant: Omit<Tenant, 'id'>): Promise<void> {
    const { data: inserted, error: insertError } = await this.client
      .from('tenant')
      .insert(tenant)
      .select('id')
      .single();
    if (insertError) throw new TenantSaveError('insert', insertError.message);

    let statusFailure: string | null = null;
    try {
      const { data: updatedUnit, error: updateError } = await this.client
        .from('unit')
        .update({ status: 'occupied' })
        .eq('id', tenant.unit_id)
        .select('id')
        .maybeSingle();
      if (updateError) statusFailure = updateError.message;
      else if (!updatedUnit) statusFailure = 'Unit was not found';
    } catch (error) {
      statusFailure = error instanceof Error ? error.message : String(error);
    }

    if (statusFailure) {
      try {
        const { data: deletedTenant, error: rollbackError } = await this.client
          .from('tenant')
          .delete()
          .eq('id', inserted.id)
          .select('id')
          .maybeSingle();

        if (rollbackError || !deletedTenant) {
          const detail = rollbackError?.message ?? 'Inserted tenant could not be removed';
          throw new TenantSaveError('rollback', detail);
        }
      } catch (error) {
        if (error instanceof TenantSaveError) throw error;
        const detail = error instanceof Error ? error.message : String(error);
        throw new TenantSaveError('rollback', detail);
      }

      throw new TenantSaveError('status', statusFailure);
    }
  }

  // ---- building / onboarding ----
  async getBuilding(): Promise<Building | null> {
    const { data, error } = await this.client.from('building').select('*').limit(1).maybeSingle();
    if (error) throw error;
    return data as Building | null;
  }
  async saveBuilding(b: Partial<Building> & { name: string }): Promise<void> {
    const existing = await this.getBuilding();
    const { error } = existing
      ? await this.client.from('building').update(b).eq('id', existing.id)
      : await this.client.from('building').insert(b);
    if (error) throw error;
  }
  async addUnitsBulk(floors: number, roomsPerFloor: number, defaultRent: number,
                     scheme: 'floor' | 'sequential' = 'floor'): Promise<number> {
    const rows = [];
    let seq = 1;
    for (let f = 1; f <= floors; f++)
      for (let r = 1; r <= roomsPerFloor; r++)
        rows.push({ floor: f, room_number: scheme === 'floor' ? f * 100 + r : seq++,
                    default_rent: defaultRent, status: 'vacant' });
    const { data, error } = await this.client.from('unit').insert(rows).select('id');
    if (error) throw error;
    this.setupDone = true;
    return data?.length ?? 0;
  }

  // True once we know this landlord has rooms; avoids a query on every
  // navigation. Null = not checked yet this session.
  setupDone: boolean | null = null;

  async hasUnits(): Promise<boolean> {
    if (this.setupDone !== null) return this.setupDone;
    const { data, error } = await this.client.from('unit').select('id').limit(1);
    if (error) throw error;
    this.setupDone = (data?.length ?? 0) > 0;
    return this.setupDone;
  }

  // ---- manage rooms ----
  async addUnit(floor: number, roomNumber: number, defaultRent: number): Promise<void> {
    const { error } = await this.client.from('unit')
      .insert({ floor, room_number: roomNumber, default_rent: defaultRent, status: 'vacant' });
    if (error) throw error;
    this.setupDone = true;
  }
  async addFloorUnits(floor: number, firstRoomNumber: number, count: number,
                      defaultRent: number): Promise<void> {
    const rows = Array.from({ length: count }, (_, i) => ({
      floor, room_number: firstRoomNumber + i, default_rent: defaultRent, status: 'vacant',
    }));
    const { error } = await this.client.from('unit').insert(rows);
    if (error) throw error;
    this.setupDone = true;
  }
  async updateUnit(id: string, roomNumber: number, defaultRent: number): Promise<void> {
    const { error } = await this.client.from('unit')
      .update({ room_number: roomNumber, default_rent: defaultRent }).eq('id', id);
    if (error) throw error;
  }
  async deleteUnits(ids: string[]): Promise<void> {
    const { error } = await this.client.from('unit').delete().in('id', ids);
    if (error) throw error;
  }
  /** Why each unit cannot be deleted, keyed by unit id. Empty = safe. */
  async unitBlockReasons(unitIds: string[]): Promise<Map<string, string>> {
    const reasons = new Map<string, string>();
    if (!unitIds.length) return reasons;
    const [tenants, entries] = await Promise.all([
      this.client.from('tenant').select('unit_id, name, is_active').in('unit_id', unitIds),
      this.client.from('rent_entry').select('unit_id').in('unit_id', unitIds),
    ]);
    if (tenants.error) throw tenants.error;
    if (entries.error) throw entries.error;
    for (const t of tenants.data ?? []) {
      if (!t.unit_id) continue;
      reasons.set(t.unit_id, t.is_active
        ? `${t.name} is staying here. Mark the tenant moved out first.`
        : 'An old tenant record is saved for this room, so it cannot be removed.');
    }
    for (const e of entries.data ?? []) {
      if (e.unit_id && !reasons.has(e.unit_id))
        reasons.set(e.unit_id, 'Rent history is saved for this room, so it cannot be removed.');
    }
    return reasons;
  }
  async vacateTenant(tenantId: string, unitId: string): Promise<void> {
    const { error } = await this.client.from('tenant')
      .update({ is_active: false, move_out_date: new Date().toISOString().slice(0, 10) })
      .eq('id', tenantId);
    if (error) throw error;
    await this.client.rpc('revoke_tenant_link', { p_tenant_id: tenantId });
    const { error: unitError } = await this.client.from('unit')
      .update({ status: 'vacant' }).eq('id', unitId);
    if (unitError) throw unitError;
  }

  // ---- money loop ----
  async ensureMonthlyEntries(month: string): Promise<void> {
    const { error } = await this.client.rpc('generate_monthly_rent_entries', { p_month: month });
    if (error) throw error;
  }
  async getBalances(month: string): Promise<RentBalance[]> {
    const { data, error } = await this.client.from('rent_balance').select('*').eq('month', month);
    if (error) throw error;
    return (data ?? []) as RentBalance[];
  }
  async getAllBalances(): Promise<RentBalance[]> {
    const { data, error } = await this.client.from('rent_balance').select('*').order('month');
    if (error) throw error;
    return (data ?? []) as RentBalance[];
  }
  async getRecentPayments(limit = 20): Promise<(Payment & { rent_entry?: { month: string; tenant_id: string } | null })[]> {
    const { data, error } = await this.client.from('payment')
      .select('*, rent_entry(month, tenant_id)')
      .order('paid_on', { ascending: false }).order('receipt_no', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []) as never[];
  }
  async recordPayment(rentEntryId: string, amount: number, method: PayMethod): Promise<{ receipt_no: number }> {
    const { data, error } = await this.client.rpc('record_payment', {
      p_rent_entry_id: rentEntryId, p_amount: amount, p_method: method,
    });
    if (error) throw error;
    return data as { receipt_no: number };
  }

  // ---- payment claims (tenant "I paid" -> landlord confirms) ----
  async getPendingClaims(): Promise<PaymentClaim[]> {
    const { data, error } = await this.client.from('payment_claim')
      .select('*, tenant(name, phone, unit_id)')
      .eq('status', 'pending').order('created_at');
    if (error) throw error;
    return (data ?? []) as PaymentClaim[];
  }
  async confirmClaim(claimId: string): Promise<{ receipt_no: number }> {
    const { data, error } = await this.client.rpc('confirm_payment_claim', { p_claim_id: claimId });
    if (error) throw error;
    return data as { receipt_no: number };
  }
  async rejectClaim(claimId: string, reason: string): Promise<void> {
    const { error } = await this.client.rpc('reject_payment_claim',
      { p_claim_id: claimId, p_reason: reason });
    if (error) throw error;
  }

  // ---- maintenance requests ----
  async getRequests(): Promise<MaintenanceRequest[]> {
    const { data, error } = await this.client.from('maintenance_request')
      .select('*, tenant(name, phone), unit(room_number, floor)')
      .order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    return (data ?? []) as MaintenanceRequest[];
  }
  async updateRequest(id: string, status: string, note: string | null): Promise<void> {
    const { error } = await this.client.from('maintenance_request')
      .update({ status, landlord_note: note,
                resolved_at: status === 'resolved' ? new Date().toISOString() : null })
      .eq('id', id);
    if (error) throw error;
  }

  // ---- tenant portal link ----
  async generateTenantLink(tenantId: string): Promise<string> {
    const { data, error } = await this.client.rpc('generate_tenant_link', { p_tenant_id: tenantId });
    if (error) throw error;
    return `${location.origin}/t/${data as string}`;
  }
  async revokeTenantLink(tenantId: string): Promise<void> {
    const { error } = await this.client.rpc('revoke_tenant_link', { p_tenant_id: tenantId });
    if (error) throw error;
  }

  // ---- tenant portal (no login, token link) ----
  async getTenantPortal(token: string): Promise<TenantPortalData> {
    const { data, error } = await this.client.rpc('get_tenant_portal', { p_token: token });
    if (error) throw error;
    return data as TenantPortalData;
  }
  async submitPaymentClaim(token: string, amount: number, method: PayMethod, paidOn: string): Promise<void> {
    const key = `${Date.now()}-${Math.random().toString(36).slice(2)}-${amount}`;
    const { error } = await this.client.rpc('submit_payment_claim', {
      p_token: token, p_amount: amount, p_method: method,
      p_paid_on: paidOn, p_note: null, p_idempotency_key: key,
    });
    if (error) throw error;
  }
  async raiseRequest(token: string, category: string, description: string): Promise<void> {
    const { error } = await this.client.rpc('raise_maintenance_request', {
      p_token: token, p_category: category, p_description: description || null,
    });
    if (error) throw error;
  }
}
