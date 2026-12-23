import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { SupabaseService } from '../../core/supabase.service';

@Component({
  selector: 'app-login',
  imports: [FormsModule, TranslatePipe],
  template: `
    <section class="card">
      <h1>{{ 'app.title' | translate }}</h1>
      <p class="sub">For landlords: rooms, rent and tenants in one place.</p>
      <label>{{ 'auth.email' | translate }}
        <input type="email" [(ngModel)]="email" autocomplete="username" />
      </label>
      <label>{{ 'auth.password' | translate }}
        <input type="password" [(ngModel)]="password" autocomplete="current-password" />
      </label>
      @if (error()) { <p class="err">{{ errorText() }}</p> }
      @if (notice()) { <p class="ok">{{ notice() }}</p> }
      <button class="primary" [disabled]="busy()" (click)="submit()">
        {{ mode() === 'login' ? 'Log in' : 'Create my account' }}
      </button>
      <button class="toggle" type="button" (click)="toggle()">
        {{ mode() === 'login' ? 'New landlord? Create account' : 'Already have account? Log in' }}
      </button>
    </section>
  `,
  styles: `
    :host { display: grid; min-height: 100dvh; place-items: center; padding: 1rem; }
    .card { width: min(100%, 22rem); display: grid; gap: 1rem; }
    h1 { margin: 0; }
    label { display: grid; gap: .3rem; font-weight: 600; }
    input { font-size: 1rem; padding: .8rem; border: 1px solid var(--line); border-radius: 10px; }
    .err { color: var(--bad); margin: 0; } .ok { color: var(--ok); font-weight: 700; margin: 0; }
    .sub { color: var(--muted); margin: 0; }
    .toggle { background: none; border: 0; color: var(--ink); text-decoration: underline;
      font-size: 1rem; min-height: 48px; }
  `,
})
export class Login {
  private sb = inject(SupabaseService);
  private router = inject(Router);
  email = '';
  password = '';
  busy = signal(false);
  error = signal(false);
  mode = signal<'login' | 'signup'>('login');
  notice = signal('');
  errorText = signal('Wrong email or password. Try again.');

  toggle() {
    this.mode.set(this.mode() === 'login' ? 'signup' : 'login');
    this.error.set(false); this.notice.set('');
  }

  async submit() {
    this.busy.set(true);
    this.error.set(false); this.notice.set('');
    if (this.mode() === 'signup') {
      const { data, error } = await this.sb.signUp(this.email.trim(), this.password);
      this.busy.set(false);
      if (error) { this.errorText.set(error.message); this.error.set(true); }
      else if (data.session) this.router.navigateByUrl('/dashboard');
      else {
        this.notice.set('Account created. Please check your email to confirm, then log in. After that, your account needs approval before you can set up your building — the app will show you how to ask on WhatsApp.');
        this.mode.set('login');
      }
      return;
    }
    const { error } = await this.sb.signIn(this.email.trim(), this.password);
    this.busy.set(false);
    if (error) { this.errorText.set('Wrong email or password. Try again.'); this.error.set(true); }
    else this.router.navigateByUrl('/dashboard');
  }
}
