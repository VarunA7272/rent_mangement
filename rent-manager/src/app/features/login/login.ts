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
      <label>{{ 'auth.email' | translate }}
        <input type="email" [(ngModel)]="email" autocomplete="username" />
      </label>
      <label>{{ 'auth.password' | translate }}
        <input type="password" [(ngModel)]="password" autocomplete="current-password" />
      </label>
      @if (error()) { <p class="err">{{ 'auth.error' | translate }}</p> }
      <button class="primary" [disabled]="busy()" (click)="submit()">{{ 'auth.login' | translate }}</button>
    </section>
  `,
  styles: `
    :host { display: grid; min-height: 100dvh; place-items: center; padding: 1rem; }
    .card { width: min(100%, 22rem); display: grid; gap: 1rem; }
    h1 { margin: 0; }
    label { display: grid; gap: .3rem; font-weight: 600; }
    input { font-size: 1rem; padding: .8rem; border: 1px solid var(--line); border-radius: 10px; }
    .err { color: var(--bad); margin: 0; }
  `,
})
export class Login {
  private sb = inject(SupabaseService);
  private router = inject(Router);
  email = '';
  password = '';
  busy = signal(false);
  error = signal(false);

  async submit() {
    this.busy.set(true);
    this.error.set(false);
    const { error } = await this.sb.signIn(this.email.trim(), this.password);
    this.busy.set(false);
    if (error) this.error.set(true);
    else this.router.navigateByUrl('/rooms');
  }
}
