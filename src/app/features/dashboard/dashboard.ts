import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { currentMonth, inr, monthLabel } from '../../core/format';
import { Building, RentBalance, Unit } from '../../core/models';
import { SupabaseService } from '../../core/supabase.service';

@Component({
  selector: 'app-dashboard',
  imports: [FormsModule, RouterLink],
  template: `
    <h2>{{ monthName }}</h2>
    @if (loading()) { <p>Loading…</p> }
    @if (failed()) { <p class="err">Could not load. Check internet and try again.</p> }
    @if (pendingClaims() > 0) {
      <a class="alert" routerLink="/payments">
        🔔 {{ pendingClaims() }} tenant(s) say "I paid" — tap to confirm
      </a>
    }
    @if (openRequests() > 0) {
      <a class="alert warn" routerLink="/requests">
        🔧 {{ openRequests() }} open complaint(s) — tap to see
      </a>
    }
    <div class="cards">
      <div class="card ok"><span>Collected</span><strong>{{ money(collected()) }}</strong></div>
      <div class="card bad"><span>Pending</span><strong>{{ money(pending()) }}</strong></div>
      <div class="card"><span>Rooms full</span><strong>{{ occupied() }} / {{ units().length }}</strong></div>
      <div class="card"><span>Tenants not paid</span><strong>{{ notPaid() }}</strong></div>
    </div>
    <a class="primary big" routerLink="/payments">💰 See who has not paid</a>
    <section class="setup">
      <h3>🏠 My building</h3>
      <label>Building name <input [(ngModel)]="form.name" placeholder="e.g. Sai PG" /></label>
      <label>Your name <input [(ngModel)]="form.owner_name" placeholder="Owner name" /></label>
      <label>Your UPI id (for tenant payment)
        <input [(ngModel)]="form.upi_id" placeholder="yourname@okhdfc" /></label>
      @if (saved()) { <p class="ok-text">✓ Saved</p> }
      <button class="primary" [disabled]="saving() || !form.name.trim()" (click)="saveBuilding()">
        {{ saving() ? 'Saving…' : 'Save' }}
      </button>
    </section>
  `,
  styles: `
    h2 { margin: .2rem 0 1rem; }
    .alert { display: block; background: #fff3cd; border: 2px solid #e0a800; color: #5c4300;
      border-radius: 12px; padding: 1rem; font-size: 1.05rem; font-weight: 700;
      text-decoration: none; margin-bottom: .7rem; }
    .alert.warn { background: #fdecea; border-color: var(--bad); color: #6b130e; }
    .cards { display: grid; grid-template-columns: 1fr 1fr; gap: .7rem; margin-bottom: 1rem; }
    .card { background: #fff; border: 1px solid var(--line); border-radius: 14px; padding: 1rem; }
    .card span { color: var(--muted); font-size: .9rem; display: block; }
    .card strong { font-size: 1.5rem; }
    .card.ok strong { color: var(--ok); } .card.bad strong { color: var(--bad); }
    .big { display: block; text-align: center; text-decoration: none; padding: 1rem; }
    .setup { margin-top: 1.4rem; background: #fff; border: 1px solid var(--line);
      border-radius: 14px; padding: 1rem; display: grid; gap: .7rem; }
    .setup h3 { margin: 0; }
    label { display: grid; gap: .3rem; font-weight: 600; }
    input { min-height: 52px; padding: .7rem; border: 1px solid var(--line);
      border-radius: 10px; font: inherit; font-size: 16px; }
    .err { color: var(--bad); } .ok-text { color: var(--ok); font-weight: 700; margin: 0; }
  `,
})
export class Dashboard {
  private sb = inject(SupabaseService);
  protected units = signal<Unit[]>([]);
  protected balances = signal<RentBalance[]>([]);
  protected pendingClaims = signal(0);
  protected openRequests = signal(0);
  protected loading = signal(true);
  protected failed = signal(false);
  protected saving = signal(false);
  protected saved = signal(false);
  protected form = { name: '', owner_name: '', upi_id: '' };
  protected monthName = monthLabel(currentMonth());
  protected collected = computed(() => this.balances().reduce((s, b) => s + b.paid, 0));
  protected pending = computed(() =>
    this.balances().reduce((s, b) => s + Math.max(b.pending, 0), 0));
  protected occupied = computed(() => this.units().filter(u => u.status === 'occupied').length);
  protected notPaid = computed(() => this.balances().filter(b => b.pending > 0).length);
  protected money = inr;

  constructor() { void this.load(); }

  private async load() {
    try {
      await this.sb.ensureMonthlyEntries(currentMonth());
      const [units, balances, claims, requests, building] = await Promise.all([
        this.sb.getUnits(), this.sb.getBalances(currentMonth()),
        this.sb.getPendingClaims(), this.sb.getRequests(), this.sb.getBuilding(),
      ]);
      this.units.set(units); this.balances.set(balances);
      this.pendingClaims.set(claims.length);
      this.openRequests.set(
        requests.filter(r => r.status === 'open' || r.status === 'in_progress').length);
      if (building) {
        this.form = { name: building.name, owner_name: building.owner_name ?? '',
                      upi_id: building.upi_id ?? '' };
      }
    } catch { this.failed.set(true); }
    finally { this.loading.set(false); }
  }

  protected async saveBuilding() {
    this.saving.set(true); this.saved.set(false);
    try {
      await this.sb.saveBuilding({
        name: this.form.name.trim(),
        owner_name: this.form.owner_name.trim() || null,
        upi_id: this.form.upi_id.trim() || null,
      });
      this.saved.set(true);
    } catch { this.failed.set(true); }
    finally { this.saving.set(false); }
  }
}
