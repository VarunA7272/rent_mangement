import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { inr, today } from '../../core/format';
import { PayMethod, RequestCategory, TenantPortalData } from '../../core/models';
import { SupabaseService } from '../../core/supabase.service';

@Component({
  selector: 'app-tenant-portal',
  imports: [FormsModule],
  template: `
    <main class="wrap">
      @if (loading()) { <p class="big-text">Loading…</p> }
      @else if (failed()) {
        <p class="big-text">❌ This link is not working.</p>
        <p>Please ask your owner for a new link.</p>
      } @else if (data(); as d) {
        <h1>Namaste {{ d.tenant_name }} 🙏</h1>
        <p class="sub">Room {{ d.room_number }}@if (d.building_name) { • {{ d.building_name }} }</p>

        @if (d.total_pending > 0) {
          <section class="due">
            <span>You have to pay</span>
            <strong>{{ money(d.total_pending) }}</strong>
            @if (d.current_month) {
              <small>This month: {{ money(d.current_month.amount_due) }}
                @if (d.current_month.paid > 0) { • paid {{ money(d.current_month.paid) }} }</small>
            }
          </section>
        } @else {
          <section class="due paid"><strong>✓ All paid. Thank you!</strong></section>
        }

        @if (message()) { <p class="ok">{{ message() }}</p> }
        @if (error()) { <p class="err">{{ error() }}</p> }

        <section class="box">
          <h2>💰 I Paid</h2>
          @if (d.upi_id && d.total_pending > 0) {
            <a class="primary big" [href]="upiLink(d)">Pay by UPI</a>
            <p class="sub">After paying, tap the green button below.</p>
          }
          <label>Amount (₹)
            <input type="number" inputmode="numeric" [(ngModel)]="amount" />
          </label>
          <div class="methods">
            <button [class.on]="method() === 'upi'" (click)="method.set('upi')">📱 UPI</button>
            <button [class.on]="method() === 'cash'" (click)="method.set('cash')">💵 Cash</button>
            <button [class.on]="method() === 'bank'" (click)="method.set('bank')">🏦 Bank</button>
          </div>
          <button class="send" [disabled]="busy() || amount <= 0" (click)="submitClaim()">
            ✓ I Paid — Send to Owner
          </button>
          <p class="sub">Owner will check and confirm. Then you will get a receipt here.</p>
        </section>

        @if (d.claims.length) {
          <section class="box">
            <h2>🧾 My payments</h2>
            @for (c of d.claims; track c.id) {
              <p class="line">{{ money(c.amount) }} • {{ c.method.toUpperCase() }} •
                @if (c.status === 'pending') { <span class="wait">⏳ Waiting for owner</span> }
                @else if (c.status === 'confirmed') { <span class="ok">✓ Confirmed</span> }
                @else { <span class="err">✗ Not received{{ c.rejection_reason ? ' — ' + c.rejection_reason : '' }}</span> }
              </p>
            }
            @for (r of d.recent_receipts; track r.receipt_no) {
              <p class="line">Receipt #{{ r.receipt_no }} • {{ money(r.amount) }} • {{ r.paid_on }}</p>
            }
          </section>
        }

        <section class="box">
          <h2>🔧 Complaint / Request</h2>
          <div class="cats">
            <button [class.on]="category() === 'plumbing'" (click)="category.set('plumbing')">🚿<span>Water</span></button>
            <button [class.on]="category() === 'electrical'" (click)="category.set('electrical')">💡<span>Light/Fan</span></button>
            <button [class.on]="category() === 'cleaning'" (click)="category.set('cleaning')">🧹<span>Cleaning</span></button>
            <button [class.on]="category() === 'appliance'" (click)="category.set('appliance')">🔌<span>Appliance</span></button>
            <button [class.on]="category() === 'other'" (click)="category.set('other')">❓<span>Other</span></button>
          </div>
          <label>Write here (optional)
            <input [(ngModel)]="description" placeholder="e.g. Tap leaking" />
          </label>
          <button class="send alt" [disabled]="busy()" (click)="submitRequest()">
            Send to Owner
          </button>
          @for (r of d.requests; track r.id) {
            <p class="line">{{ r.category }} •
              @if (r.status === 'open') { <span class="wait">🔴 Sent</span> }
              @else if (r.status === 'in_progress') { <span class="wait">🟡 Work started</span> }
              @else if (r.status === 'resolved') { <span class="ok">✅ Done</span> }
              @else { <span>Closed</span> }
              @if (r.landlord_note) { <br /><small>Owner: {{ r.landlord_note }}</small> }
            </p>
          }
        </section>
      }
    </main>
  `,
  styles: `
    .wrap { max-width: 30rem; margin: 0 auto; padding: 1rem 1rem 3rem; display: grid; gap: 1rem; }
    h1 { margin: .5rem 0 0; } h2 { margin: 0 0 .6rem; }
    .sub { color: var(--muted); margin: 0; }
    .big-text { font-size: 1.3rem; font-weight: 700; }
    .due { background: #fff3cd; border: 2px solid #e0a800; border-radius: 16px;
      padding: 1.2rem; display: grid; gap: .2rem; text-align: center; }
    .due strong { font-size: 2.2rem; }
    .due.paid { background: #e6f4ea; border-color: var(--ok); color: var(--ok); }
    .due.paid strong { font-size: 1.5rem; }
    .box { background: #fff; border: 1px solid var(--line); border-radius: 16px;
      padding: 1rem; display: grid; gap: .8rem; }
    label { display: grid; gap: .3rem; font-weight: 700; }
    input { min-height: 60px; font-size: 1.3rem; padding: .7rem;
      border: 1px solid var(--line); border-radius: 12px; width: 100%; }
    .methods, .cats { display: flex; gap: .5rem; flex-wrap: wrap; }
    .methods button, .cats button { flex: 1; min-height: 64px; font-size: 1.05rem;
      font-weight: 700; border-radius: 12px; border: 2px solid var(--line);
      background: #fff; display: grid; place-items: center; padding: .4rem; }
    .cats button { font-size: 1.6rem; } .cats button span { font-size: .85rem; }
    .methods button.on, .cats button.on { border-color: var(--ink); background: var(--vacant); }
    .send { min-height: 64px; font-size: 1.2rem; font-weight: 800; color: #fff;
      background: var(--ok); border: 0; border-radius: 14px; }
    .send.alt { background: var(--ink); }
    .send:disabled { opacity: .6; }
    .big { display: block; text-align: center; text-decoration: none; padding: 1rem; }
    .line { margin: 0; padding: .5rem 0; border-top: 1px solid var(--line); }
    .ok { color: var(--ok); font-weight: 700; }
    .err { color: var(--bad); font-weight: 700; }
    .wait { color: #8a6100; font-weight: 700; }
  `,
})
export class TenantPortal {
  private sb = inject(SupabaseService);
  private route = inject(ActivatedRoute);
  private token = this.route.snapshot.paramMap.get('token') ?? '';
  protected data = signal<TenantPortalData | null>(null);
  protected loading = signal(true);
  protected failed = signal(false);
  protected busy = signal(false);
  protected message = signal('');
  protected error = signal('');
  protected method = signal<PayMethod>('upi');
  protected category = signal<RequestCategory>('plumbing');
  protected amount = 0;
  protected description = '';
  protected money = inr;

  constructor() { void this.load(); }

  protected upiLink(d: TenantPortalData): string {
    const params = new URLSearchParams({
      pa: d.upi_id ?? '', pn: d.owner_name ?? d.building_name ?? 'Rent',
      am: String(d.total_pending), cu: 'INR', tn: `Room ${d.room_number} rent`,
    });
    return `upi://pay?${params.toString()}`;
  }

  private async load() {
    try {
      const d = await this.sb.getTenantPortal(this.token);
      this.data.set(d);
      this.amount = d.total_pending;
    } catch { this.failed.set(true); }
    finally { this.loading.set(false); }
  }

  protected async submitClaim() {
    this.busy.set(true); this.message.set(''); this.error.set('');
    try {
      await this.sb.submitPaymentClaim(this.token, Math.round(this.amount),
        this.method(), today());
      this.message.set('✓ Sent to owner. Please wait for confirmation.');
      await this.load();
    } catch { this.error.set('Could not send. Check internet and try again.'); }
    finally { this.busy.set(false); }
  }

  protected async submitRequest() {
    this.busy.set(true); this.message.set(''); this.error.set('');
    try {
      await this.sb.raiseRequest(this.token, this.category(), this.description.trim());
      this.description = '';
      this.message.set('✓ Complaint sent to owner.');
      await this.load();
    } catch { this.error.set('Could not send. Check internet and try again.'); }
    finally { this.busy.set(false); }
  }
}
