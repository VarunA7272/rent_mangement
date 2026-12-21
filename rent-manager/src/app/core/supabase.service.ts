import { Injectable, signal } from '@angular/core';
import { createClient, Session, SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase.config';
import { Unit } from './models';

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
}
