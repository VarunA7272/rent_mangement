import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LANGS, LanguageService } from '../core/language.service';
import { Lang } from '../core/models';
import { SupabaseService } from '../core/supabase.service';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TranslatePipe],
  template: `
    <header class="top">
      <h1>{{ 'app.title' | translate }}</h1>
      <select [value]="lang.current()" (change)="lang.set($any($event.target).value)" aria-label="Language">
        @for (l of langs; track l.code) { <option [value]="l.code">{{ l.label }}</option> }
      </select>
      @if (isAdmin()) { <a class="link" routerLink="/admin">👑 Approvals</a> }
      <button class="link" (click)="logout()">{{ 'auth.logout' | translate }}</button>
    </header>
    <main><router-outlet /></main>
    <nav class="bottom">
      <a routerLink="/dashboard" routerLinkActive="on"><span>🏠</span>Home</a>
      <a routerLink="/rooms" routerLinkActive="on"><span>🏢</span>{{ 'nav.rooms' | translate }}</a>
      <a routerLink="/payments" routerLinkActive="on"><span>₹</span>Money</a>
      <a routerLink="/requests" routerLinkActive="on"><span>🔧</span>Requests</a>
    </nav>
  `,
  styles: `
    :host { display: flex; flex-direction: column; min-height: 100dvh; }
    .top { display: flex; align-items: center; gap: .5rem; padding: .75rem 1rem; background: var(--ink); color: #fff; }
    .top h1 { flex: 1; font-size: 1.1rem; margin: 0; }
    .top select { font-size: 1rem; padding: .4rem; border-radius: 8px; }
    .link { background: none; border: 0; color: #fff; text-decoration: underline; font-size: .9rem; }
    main { flex: 1; padding: 1rem; padding-bottom: 5.5rem; }
    .bottom { position: fixed; inset: auto 0 0 0; display: grid; grid-template-columns: repeat(4, 1fr);
      background: #fff; border-top: 1px solid var(--line); padding-bottom: env(safe-area-inset-bottom); }
    .bottom a { display: flex; flex-direction: column; align-items: center; gap: .15rem; padding: .6rem 0;
      color: #334155; text-decoration: none; font-size: .85rem; min-height: 56px; }
    .bottom a span { font-size: 1.4rem; line-height: 1; }
    .bottom a.on { color: var(--ink); font-weight: 700; box-shadow: inset 0 3px 0 var(--ink); }
  `,
})
export class Shell {
  protected lang = inject(LanguageService);
  private sb = inject(SupabaseService);
  private router = inject(Router);
  protected langs = LANGS;
  protected isAdmin = signal(false);

  constructor() {
    this.sb.getMyProfile()
      .then(p => this.isAdmin.set(!!p?.is_admin))
      .catch(() => this.isAdmin.set(false));
  }

  async logout() {
    await this.sb.signOut();
    this.router.navigateByUrl('/login');
  }
}
