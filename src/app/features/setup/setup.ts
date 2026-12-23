import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { inr } from '../../core/format';
import { LANGS, LanguageService } from '../../core/language.service';
import { Lang, Unit } from '../../core/models';
import { SupabaseService } from '../../core/supabase.service';

/**
 * First-time building setup for a new landlord (0 rooms).
 * Step 1 building details, step 2 room structure, step 3 check + start.
 * After rooms are created, changes go through Manage rooms — safer than
 * silently deleting just-created rooms.
 */
@Component({
  selector: 'app-setup',
  imports: [FormsModule, RouterLink],
  template: `
    <div class="progress" aria-hidden="true">
      @for (n of [1, 2, 3]; track n) { <span [class.on]="step() >= n"></span> }
    </div>

    @if (alreadyDone()) {
      <h2>✓ Your building is already set up</h2>
      <p class="sub">You already have rooms. To add or change rooms, use Manage rooms.</p>
      <a class="primary big" routerLink="/rooms/manage">⚙️ Manage rooms</a>
      <a class="primary big alt" routerLink="/dashboard">Go to Home</a>
    } @else if (step() === 1) {
      <h2>Welcome! Set up your building</h2>
      <p class="sub">Step 1 of 3 — basic details. You can change everything later.</p>
      <label>Building name
        <input [(ngModel)]="buildingName" placeholder="e.g. Sri Sai Residency" />
      </label>
      <label>Your UPI id (for tenant payments)
        <input [(ngModel)]="upiId" placeholder="yourname@okhdfc" />
      </label>
      <label>Language
        <select [(ngModel)]="language">
          @for (l of langs; track l.code) { <option [value]="l.code">{{ l.label }}</option> }
        </select>
      </label>
      @if (error()) { <p class="err">{{ error() }}</p> }
      <button class="primary big" [disabled]="busy()" (click)="saveStep1()">
        {{ busy() ? 'Saving…' : 'Next: My rooms →' }}
      </button>
    } @else if (step() === 2) {
      <h2>How is your building made?</h2>
      <p class="sub">Step 2 of 3 — tell us the structure, we create all rooms.
        If one floor is different, fix it later in Manage rooms.</p>
      <label>How many floors?
        <input type="number" inputmode="numeric" min="1" max="50" [ngModel]="floorCount()" (ngModelChange)="floorCount.set($event)" />
      </label>
      <label>Rooms on each floor?
        <input type="number" inputmode="numeric" min="1" max="50" [ngModel]="perFloor()" (ngModelChange)="perFloor.set($event)" />
      </label>
      <label>Room numbers like?
        <select [ngModel]="scheme()" (ngModelChange)="scheme.set($event)">
          <option value="floor">101, 102 … 201, 202</option>
          <option value="sequential">1, 2, 3, 4 …</option>
        </select>
      </label>
      <label>Rent for one room (₹)
        <input type="number" inputmode="numeric" min="0" [ngModel]="rent()" (ngModelChange)="rent.set($event)" />
      </label>
      <p class="preview">{{ preview() }}</p>
      @if (error()) { <p class="err">{{ error() }}</p> }
      <div class="row">
        <button class="primary big alt" [disabled]="busy()" (click)="step.set(1)">← Back</button>
        <button class="primary big" [disabled]="busy()" (click)="createRooms()">
          {{ busy() ? 'Creating…' : 'Create my rooms ✓' }}
        </button>
      </div>
    } @else {
      <h2>✓ Your building is ready</h2>
      <p class="sub">Step 3 of 3 — {{ created().length }} rooms created.
        Something wrong? Change it in Manage rooms.</p>
      @for (f of createdFloors(); track f.floor) {
        <h3>Floor {{ f.floor }}</h3>
        <div class="grid">
          @for (u of f.units; track u.id) {
            <div class="room"><span>{{ u.room_number }}</span>
              <small>{{ money(u.default_rent) }}</small></div>
          }
        </div>
      }
      <a class="primary big alt" routerLink="/rooms/manage">⚙️ Change rooms</a>
      <button class="primary big" (click)="start()">Start using app →</button>
    }
  `,
  styles: `
    .progress { display: flex; gap: .35rem; margin-bottom: 1rem; }
    .progress span { flex: 1; height: 6px; border-radius: 99px; background: var(--line); }
    .progress span.on { background: var(--ok); }
    h2 { margin: .2rem 0 .3rem; }
    .sub { color: var(--muted); margin: 0 0 1rem; }
    label { display: grid; gap: .3rem; font-weight: 700; margin-bottom: .8rem; }
    input, select { min-height: 56px; padding: .7rem; border: 1px solid var(--line);
      border-radius: 12px; font: inherit; font-size: 1.1rem; background: #fff; width: 100%; }
    .preview { background: #fff; border: 1px dashed #8fb0c4; border-radius: 14px;
      padding: .9rem; font-size: 1.05rem; }
    .big { display: block; width: 100%; text-align: center; text-decoration: none;
      min-height: 58px; margin-top: .6rem; }
    .big.alt { background: #fff; color: var(--ink); border: 2px solid var(--ink); }
    .row { display: flex; gap: .5rem; } .row > * { flex: 1; }
    .err { color: var(--bad); font-weight: 600; }
    h3 { margin: 1rem 0 .4rem; font-size: 1rem; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: .5rem; }
    .room { min-height: 64px; border-radius: 12px; background: var(--vacant); color: var(--ink);
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      font-size: 1.15rem; font-weight: 700; }
    .room small { font-size: .75rem; font-weight: 500; }
  `,
})
export class Setup {
  private sb = inject(SupabaseService);
  private langService = inject(LanguageService);
  private router = inject(Router);
  protected langs = LANGS;
  protected money = inr;

  protected step = signal(1);
  protected busy = signal(false);
  protected error = signal('');
  protected alreadyDone = signal(false);
  protected created = signal<Unit[]>([]);
  protected createdFloors = computed(() => {
    const byFloor = new Map<number, Unit[]>();
    for (const u of this.created()) byFloor.set(u.floor, [...(byFloor.get(u.floor) ?? []), u]);
    return [...byFloor.entries()].sort((a, b) => b[0] - a[0])
      .map(([floor, units]) => ({ floor, units: units.sort((a, b) => a.room_number - b.room_number) }));
  });

  protected buildingName = '';
  protected upiId = '';
  protected language: Lang = 'en';
  protected floorCount = signal(2);
  protected perFloor = signal(3);
  protected scheme = signal<'floor' | 'sequential'>('floor');
  protected rent = signal(5000);

  protected preview = computed(() => {
    const floors = this.clamp(this.floorCount()), per = this.clamp(this.perFloor());
    const rent = Math.max(0, Math.round(this.rent() || 0));
    const range = this.scheme() === 'floor'
      ? `101 to ${floors * 100 + per}` : `1 to ${floors * per}`;
    return `Preview: ${floors * per} rooms on ${floors} floor(s) · numbers ${range} · ${inr(rent)} each`;
  });

  constructor() { void this.load(); }

  private clamp(n: number): number {
    return Math.max(1, Math.min(50, Math.round(n || 1)));
  }

  private async load() {
    try {
      const [building, units] = await Promise.all([this.sb.getBuilding(), this.sb.getUnits()]);
      if (units.length > 0) { this.alreadyDone.set(true); return; }
      if (building) {
        this.buildingName = building.name;
        this.upiId = building.upi_id ?? '';
        this.language = building.default_language ?? 'en';
      }
    } catch { /* start fresh; saving will surface any real error */ }
  }

  protected async saveStep1() {
    if (!this.buildingName.trim()) {
      this.error.set('Please write your building name.');
      return;
    }
    this.busy.set(true); this.error.set('');
    try {
      await this.sb.saveBuilding({
        name: this.buildingName.trim(),
        upi_id: this.upiId.trim() || null,
        default_language: this.language,
      });
      this.langService.set(this.language);
      this.step.set(2);
    } catch {
      this.error.set('Could not save. Check internet and try again.');
    } finally { this.busy.set(false); }
  }

  protected async createRooms() {
    const floors = this.clamp(this.floorCount()), per = this.clamp(this.perFloor());
    const rent = Math.max(0, Math.round(this.rent() || 0));
    this.busy.set(true); this.error.set('');
    try {
      await this.sb.addUnitsBulk(floors, per, rent, this.scheme());
      this.created.set(await this.sb.getUnits());
      this.step.set(3);
    } catch {
      this.error.set('Could not create rooms. Check internet and try again.');
    } finally { this.busy.set(false); }
  }

  protected start() { void this.router.navigateByUrl('/dashboard'); }
}
