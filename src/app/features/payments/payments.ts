import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { currentMonth, inr, monthLabel, shiftMonth, waLink } from '../../core/format';
import { PaymentClaim, PayMethod, RentBalance, Tenant, Unit } from '../../core/models';
import { SupabaseService } from '../../core/supabase.service';

interface Row {
  balance: RentBalance; tenant: Tenant | null; room: number | null;
  amount: number; method: PayMethod;
}

@Component({
  selector: 'app-payments',
  imports: [FormsModule],
  template: `
    <div class="monthbar">
      <button (click)="moveMonth(-1)" aria-label="Previous month">◀</button>
      <h2>{{ label() }}</h2>
      <button (click)="moveMonth(1)" aria-label="Next month">▶</button>
    </div>
    @if (loading()) { <p>Loading…</p> }
    @if (failed()) { <p class="err">Could not load. Check internet and try again.</p> }
    @if (message()) { <p class="ok-text">{{ message() }}</p> }

    @if (claims().length) {
      <h3>🔔 Tenant says "I paid" — please confirm</h3>
      @for (c of claims(); track c.id) {
        <section class="claim">
          <strong>{{ c.tenant?.name ?? 'Tenant' }}</strong>
          <span class="amt">{{ money(c.amount) }} • {{ c.method.toUpperCase() }} • {{ c.paid_on }}</span>
          <div class="row">
            <button class="yes" [disabled]="busy()" (click)="confirm(c)">✓ Received</button>
            <button class="no" [disabled]="busy()" (click)="reject(c)">✗ Not received</button>
          </div>
        </section>
      }
    }

    <div class="totals">
      <span>Collected <strong class="ok">{{ money(collected()) }}</strong></span>
      <span>Pending <strong class="bad">{{ money(pending()) }}</strong></span>
    </div>

    <h3>⏳ Not paid yet</h3>
    @for (r of unpaid(); track r.balance.id) {
      <section class="person">
        <div class="head">
          <strong>{{ r.tenant?.name ?? 'Tenant' }}</strong>
          <span>Room {{ r.room ?? '—' }}</span>
          <strong class="bad">{{ money(r.balance.pending) }} pending</strong>
        </div>
        @if (r.balance.paid > 0) {
          <p class="sub">Paid {{ money(r.balance.paid) }} of {{ money(r.balance.amount_due) }}</p>
        }
        <div class="row">
          <input type="number" inputmode="numeric" [(ngModel)]="r.amount" aria-label="Amount" />
          <select [(ngModel)]="r.method" aria-label="Method">
            <option value="upi">UPI</option><option value="cash">Cash</option>
            <option value="bank">Bank</option>
          </select>
          <button class="primary" [disabled]="busy() || r.amount <= 0" (click)="record(r)">
            ✓ Paid
          </button>
        </div>
        @if (r.tenant?.phone) {
          <a class="wa" target="_blank" rel="noopener" [href]="remindLink(r)">
            💬 Remind on WhatsApp
          </a>
        }
      </section>
    } @empty {
      @if (!loading()) { <p class="ok-text">🎉 Everyone has paid for {{ label() }}.</p> }
    }

    <h3>🧾 Recent receipts</h3>
    @for (p of receipts(); track p.id) {
      <p class="receipt">#{{ p.receipt_no }} • {{ money(p.amount) }} •
        {{ (p.method ?? '').toUpperCase() }} • {{ p.paid_on }} •
        {{ tenantName(p.rent_entry?.tenant_id) }}</p>
    } @empty { <p class="sub">No payments yet.</p> }
  `,
  styles: `
    .monthbar { display: flex; align-items: center; justify-content: space-between; }
    .monthbar button { width: 56px; height: 56px; font-size: 1.2rem; border-radius: 12px;
      border: 1px solid var(--line); background: #fff; }
    .monthbar h2 { margin: 0; font-size: 1.2rem; }
    .claim, .person { background: #fff; border: 1px solid var(--line); border-radius: 14px;
      padding: 1rem; margin-bottom: .7rem; display: grid; gap: .6rem; }
    .claim { border: 2px solid #e0a800; background: #fffaf0; }
    .amt { font-size: 1.15rem; font-weight: 700; }
    .row { display: flex; gap: .5rem; }
    .row input { flex: 1; min-height: 56px; font-size: 1.1rem; padding: .6rem;
      border: 1px solid var(--line); border-radius: 10px; min-width: 0; }
    .row select { min-height: 56px; font-size: 1rem; border-radius: 10px;
      border: 1px solid var(--line); padding: 0 .4rem; }
    .yes, .no { flex: 1; min-height: 60px; font-size: 1.1rem; font-weight: 800;
      border-radius: 12px; border: 0; color: #fff; }
    .yes { background: var(--ok); } .no { background: var(--bad); }
    .head { display: flex; gap: .8rem; flex-wrap: wrap; align-items: baseline; }
    .totals { display: flex; gap: 1.2rem; font-size: 1.05rem; margin: 1rem 0; flex-wrap: wrap; }
    .ok { color: var(--ok); } .bad { color: var(--bad); }
    .sub { color: var(--muted); margin: 0; }
    .wa { color: #128c4a; font-weight: 700; text-decoration: none; padding: .4rem 0; }
    .receipt { background: #fff; border: 1px solid var(--line); border-radius: 10px;
      padding: .7rem 1rem; margin: 0 0 .5rem; }
    .err { color: var(--bad); } .ok-text { color: var(--ok); font-weight: 700; }
  `,
})
export class Payments {
  private sb = inject(SupabaseService);
  protected month = signal(currentMonth());
  protected rows = signal<Row[]>([]);
  protected claims = signal<PaymentClaim[]>([]);
  protected receipts = signal<{ id: string; receipt_no: number; amount: number;
    method: string | null; paid_on: string;
    rent_entry?: { month: string; tenant_id: string } | null }[]>([]);
  protected tenants = signal<Tenant[]>([]);
  protected loading = signal(true);
  protected failed = signal(false);
  protected busy = signal(false);
  protected message = signal('');
  protected money = inr;
  protected label = computed(() => monthLabel(this.month()));
  protected unpaid = computed(() => this.rows().filter(r => r.balance.pending > 0));
  protected collected = computed(() =>
    this.rows().reduce((s, r) => s + r.balance.paid, 0));
  protected pending = computed(() =>
    this.rows().reduce((s, r) => s + Math.max(r.balance.pending, 0), 0));

  constructor() { void this.load(); }

  protected tenantName(id?: string): string {
    return this.tenants().find(t => t.id === id)?.name ?? '';
  }
  protected remindLink(r: Row): string {
    const msg = `Namaste ${r.tenant?.name ?? ''}, rent ${inr(r.balance.pending)} ` +
      `for ${this.label()} is pending. Please pay and update. Thank you.`;
    return waLink(r.tenant?.phone ?? null, msg);
  }
  protected moveMonth(delta: number) {
    this.month.set(shiftMonth(this.month(), delta));
    void this.load();
  }

  private async load() {
    this.loading.set(true); this.failed.set(false);
    try {
      await this.sb.ensureMonthlyEntries(this.month());
      const [balances, tenants, units, claims, receipts] = await Promise.all([
        this.sb.getBalances(this.month()), this.sb.getActiveTenants(),
        this.sb.getUnits(), this.sb.getPendingClaims(), this.sb.getRecentPayments(),
      ]);
      this.tenants.set(tenants); this.claims.set(claims);
      this.receipts.set(receipts as never[]);
      const roomOf = new Map(units.map((u: Unit) => [u.id, u.room_number]));
      this.rows.set(balances.map(balance => {
        const tenant = tenants.find(t => t.id === balance.tenant_id) ?? null;
        return { balance, tenant, room: tenant ? roomOf.get(tenant.unit_id) ?? null : null,
                 amount: Math.max(balance.pending, 0), method: 'upi' as PayMethod };
      }).sort((a, b) => b.balance.pending - a.balance.pending));
    } catch { this.failed.set(true); }
    finally { this.loading.set(false); }
  }

  protected async record(r: Row) {
    this.busy.set(true); this.message.set('');
    try {
      const res = await this.sb.recordPayment(r.balance.id, Math.round(r.amount), r.method);
      this.message.set(`✓ Payment saved. Receipt #${res.receipt_no}`);
      await this.load();
    } catch { this.failed.set(true); }
    finally { this.busy.set(false); }
  }
  protected async confirm(c: PaymentClaim) {
    this.busy.set(true); this.message.set('');
    try {
      const res = await this.sb.confirmClaim(c.id);
      this.message.set(`✓ Confirmed. Receipt #${res.receipt_no}`);
      await this.load();
    } catch { this.failed.set(true); }
    finally { this.busy.set(false); }
  }
  protected async reject(c: PaymentClaim) {
    this.busy.set(true); this.message.set('');
    try {
      await this.sb.rejectClaim(c.id, 'Not received. Please check and try again.');
      this.message.set('Marked as not received. Tenant will see this.');
      await this.load();
    } catch { this.failed.set(true); }
    finally { this.busy.set(false); }
  }
}
