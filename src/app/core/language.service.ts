import { Injectable, inject, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { Lang } from './models';

export const LANGS: { code: Lang; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'te', label: 'తెలుగు' },
  { code: 'kn', label: 'ಕನ್ನಡ' },
];

@Injectable({ providedIn: 'root' })
export class LanguageService {
  private translate = inject(TranslateService);
  readonly current = signal<Lang>('en');

  init() {
    let saved: string | null = null;
    try { saved = localStorage.getItem('lang'); } catch { /* storage unavailable */ }
    this.set(LANGS.some(l => l.code === saved) ? (saved as Lang) : 'en');
  }
  set(lang: Lang) {
    this.current.set(lang);
    this.translate.use(lang);
    try { localStorage.setItem('lang', lang); } catch { /* ignore */ }
  }
}
