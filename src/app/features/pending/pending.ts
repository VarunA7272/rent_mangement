import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ADMIN_WHATSAPP_NUMBER } from '../../core/app.config-values';
import { waLink } from '../../core/format';
import { LandlordProfile } from '../../core/models';
import { SupabaseService } from '../../core/supabase.service';

/**
 * Shown to a registered landlord who is not approved yet
 * (or whose account was not approved). No app data is reachable
 * from here; the database gate enforces the same rule.
 */
@Component({
  selector: 'app-pending',
  template: `
    <section class="card">
      @if (loading()) {
        <h1>⏳ Checking your account…</h1>
      } @else if (rejected()) {
        <h1>Account not approved</h1>
        <p>Sorry, this account was not approved for Rent Manager.
           If you think this is a mistake, message us on WhatsApp.</p>
      } @else {
        <h1>⏳ Waiting for approval</h1>
        <p>Your account is created. Before you can set up your building,
           the Rent Manager team must approve your account.</p>
        <p>Tap the green button and send the ready WhatsApp message.
           We will approve you after that.</p>
      }
      @if (email()) { <p class="who">Registered email: <strong>{{ email() }}</strong></p> }
      @if (stillWaiting()) { <p class="note">Not approved yet. Please send the WhatsApp message, then check again.</p> }
      @if (failed()) { <p class="err">Could not check. Check internet and try again.</p> }

      @if (whatsappLink(); as link) {
        <a class="whatsapp" [href]="link" target="_blank" rel="noopener">
          💬 Ask approval on WhatsApp
        </a>
      } @else {
        <button class="whatsapp" disabled>💬 Ask approval on WhatsApp</button>
        <p class="note">Approval contact number is not set yet. Please wait — your account is in the approval list.</p>
      }

      @if (!rejected()) {
        <button class="primary big" [disabled]="checking()" (click)="checkAgain()">
          {{ checking() ? 'Checking…' : '✓ I have been approved — check again' }}
        </button>
      }
      <button class="toggle" type="button" (click)="logout()">Log out</button>
    </section>
  `,
  styles: `
    :host { display: grid; min-height: 100dvh; place-items: center; padding: 1rem; }
    .card { width: min(100%, 24rem); display: grid; gap: 1rem; background: #fff;
      border: 1px solid var(--line); border-radius: 16px; padding: 1.4rem; }
    h1 { margin: 0; font-size: 1.5rem; }
    p { margin: 0; }
    .who { color: var(--muted); }
    .note { background: #fff3cd; border-radius: 10px; padding: .7rem .9rem; font-weight: 600; }
    .err { color: var(--bad); font-weight: 600; }
    .whatsapp { display: block; text-align: center; text-decoration: none;
      background: #25d366; color: #07351a; border: 0; border-radius: 14px;
      padding: 1rem; font-size: 1.1rem; font-weight: 800; min-height: 60px; }
    .whatsapp:disabled { opacity: .55; }
    .big { min-height: 60px; font-size: 1.05rem; }
    .toggle { background: none; border: 0; color: var(--ink);
      text-decoration: underline; font-size: 1rem; min-height: 48px; }
  `,
})
export class Pending {
  private sb = inject(SupabaseService);
  private router = inject(Router);
  protected profile = signal<LandlordProfile | null>(null);
  protected loading = signal(true);
  protected checking = signal(false);
  protected stillWaiting = signal(false);
  protected failed = signal(false);
  protected rejected = computed(() => this.profile()?.status === 'rejected');
  protected email = computed(() =>
    this.profile()?.email ?? this.sb.session()?.user.email ?? '');
  protected whatsappLink = computed(() => {
    if (!ADMIN_WHATSAPP_NUMBER) return null;
    const name = this.profile()?.display_name?.trim();
    const message =
      `Namaste, I registered on Rent Manager as a landlord.` +
      (name ? ` My name is ${name}.` : '') +
      ` My email is ${this.email()}. Please approve my account.`;
    return waLink(ADMIN_WHATSAPP_NUMBER, message);
  });

  constructor() { void this.load(); }

  private async load() {
    try {
      const profile = await this.sb.getMyProfile(true);
      this.profile.set(profile);
      if (profile && (profile.status === 'approved' || profile.is_admin))
        this.router.navigateByUrl('/dashboard');
    } catch { this.failed.set(true); }
    finally { this.loading.set(false); }
  }

  protected async checkAgain() {
    this.checking.set(true);
    this.stillWaiting.set(false); this.failed.set(false);
    try {
      const profile = await this.sb.getMyProfile(true);
      this.profile.set(profile);
      if (profile && (profile.status === 'approved' || profile.is_admin))
        this.router.navigateByUrl('/dashboard');
      else this.stillWaiting.set(true);
    } catch { this.failed.set(true); }
    finally { this.checking.set(false); }
  }

  protected async logout() {
    await this.sb.signOut();
    this.router.navigateByUrl('/login');
  }
}
