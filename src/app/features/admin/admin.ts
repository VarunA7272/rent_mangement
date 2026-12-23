import { Component, computed, inject, signal } from '@angular/core';
import { LandlordProfile, LandlordStatus } from '../../core/models';
import { SupabaseService } from '../../core/supabase.service';

/**
 * Approver screen (admin only): approve or reject landlord accounts.
 * RLS in the database enforces admin-only access and blocks
 * changing your own row; this screen is just the buttons.
 */
@Component({
  selector: 'app-admin',
  template: `
    <h2>👑 Landlord approvals</h2>
    @if (loading()) { <p>Loading…</p> }
    @if (failed()) { <p class="err">Could not load. Check internet and try again.</p> }
    @if (message()) { <p class="ok-text">{{ message() }}</p> }

    <h3>⏳ Waiting for approval ({{ pending().length }})</h3>
    @for (p of pending(); track p.user_id) {
      <section class="card">
        <strong>{{ p.display_name || 'Landlord' }}</strong>
        <span>{{ p.email }}</span>
        <span class="muted">Registered {{ date(p.created_at) }}</span>
        <div class="row">
          <button class="yes" [disabled]="busy()" (click)="setStatus(p, 'approved')">✓ Approve</button>
          <button class="no" [disabled]="busy()" (click)="setStatus(p, 'rejected')">✗ Reject</button>
        </div>
      </section>
    } @empty {
      @if (!loading()) { <p class="muted">No one is waiting. 🎉</p> }
    }

    <h3>✓ Approved landlords ({{ approved().length }})</h3>
    @for (p of approved(); track p.user_id) {
      <section class="card">
        <strong>{{ p.display_name || 'Landlord' }}{{ p.is_admin ? ' 👑' : '' }}</strong>
        <span>{{ p.email }}</span>
        @if (isMe(p)) {
          <span class="muted">This is you. Your account cannot be stopped.</span>
        } @else if (confirmStop() === p.user_id) {
          <span class="warn">Stop this landlord's access? They will not be able to use the app.</span>
          <div class="row">
            <button class="no" [disabled]="busy()" (click)="setStatus(p, 'rejected')">Yes, stop access</button>
            <button class="keep" [disabled]="busy()" (click)="confirmStop.set(null)">No, keep</button>
          </div>
        } @else {
          <button class="keep" [disabled]="busy()" (click)="confirmStop.set(p.user_id)">
            Stop access
          </button>
        }
      </section>
    }

    @if (rejected().length) {
      <h3>✗ Not approved ({{ rejected().length }})</h3>
      @for (p of rejected(); track p.user_id) {
        <section class="card">
          <strong>{{ p.display_name || 'Landlord' }}</strong>
          <span>{{ p.email }}</span>
          <span class="muted">Registered {{ date(p.created_at) }}</span>
          <button class="yes" [disabled]="busy()" (click)="setStatus(p, 'approved')">
            ✓ Approve now
          </button>
        </section>
      }
    }
  `,
  styles: `
    h2 { margin: .2rem 0 1rem; } h3 { margin: 1.4rem 0 .6rem; }
    .card { background: #fff; border: 1px solid var(--line); border-radius: 14px;
      padding: 1rem; margin-bottom: .7rem; display: grid; gap: .35rem; }
    .muted { color: var(--muted); } .warn { color: var(--bad); font-weight: 700; }
    .err { color: var(--bad); font-weight: 700; }
    .ok-text { color: var(--ok); font-weight: 700; }
    .row { display: flex; gap: .5rem; margin-top: .4rem; }
    .row button { flex: 1; }
    button { min-height: 56px; border-radius: 12px; border: 0;
      font-size: 1.05rem; font-weight: 800; padding: .6rem; }
    button:disabled { opacity: .55; }
    .yes { background: var(--ok); color: #fff; }
    .no { background: var(--bad); color: #fff; }
    .keep { background: #fff; color: var(--ink); border: 2px solid var(--line); }
  `,
})
export class Admin {
  private sb = inject(SupabaseService);
  protected profiles = signal<LandlordProfile[]>([]);
  protected loading = signal(true);
  protected busy = signal(false);
  protected failed = signal(false);
  protected message = signal('');
  protected confirmStop = signal<string | null>(null);
  protected pending = computed(() => this.profiles().filter(p => p.status === 'pending'));
  protected approved = computed(() => this.profiles().filter(p => p.status === 'approved'));
  protected rejected = computed(() => this.profiles().filter(p => p.status === 'rejected'));

  constructor() { void this.load(); }

  protected isMe(p: LandlordProfile): boolean {
    return p.user_id === this.sb.session()?.user.id;
  }
  protected date(iso: string): string {
    return new Date(iso).toLocaleDateString('en-IN',
      { day: 'numeric', month: 'short', year: 'numeric' });
  }

  private async load() {
    try { this.profiles.set(await this.sb.listLandlordProfiles()); }
    catch { this.failed.set(true); }
    finally { this.loading.set(false); }
  }

  protected async setStatus(p: LandlordProfile, status: LandlordStatus) {
    this.busy.set(true); this.failed.set(false); this.message.set('');
    try {
      await this.sb.setLandlordStatus(p.user_id, status);
      this.confirmStop.set(null);
      this.message.set(status === 'approved'
        ? `✓ ${p.email} approved. They can now set up their building.`
        : `✗ ${p.email} is not approved. They cannot use the app.`);
      await this.load();
    } catch { this.failed.set(true); }
    finally { this.busy.set(false); }
  }
}
