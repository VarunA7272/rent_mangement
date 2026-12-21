import { Injectable, signal } from '@angular/core';
import { createClient, Session, SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase.config';
import { Tenant, Unit } from './models';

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
    return this.client.auth.signOut();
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
}
