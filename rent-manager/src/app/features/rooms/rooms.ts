import { Component, computed, inject, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Unit } from '../../core/models';
import { SupabaseService } from '../../core/supabase.service';

@Component({
  selector: 'app-rooms',
  imports: [TranslatePipe],
  template: `
    <div class="legend">
      <span class="dot occupied"></span>{{ 'rooms.occupied' | translate }}
      <span class="dot vacant"></span>{{ 'rooms.vacant' | translate }}
    </div>
    @if (loading()) { <p>{{ 'common.loading' | translate }}</p> }
    @if (failed()) { <p class="err">{{ 'common.error' | translate }}</p> }
    @for (f of floors(); track f.floor) {
      <h2>{{ 'rooms.floor' | translate }} {{ f.floor }}</h2>
      <div class="grid">
        @for (u of f.units; track u.id) {
          <button class="room" [class]="u.status">{{ u.room_number }}</button>
        }
      </div>
    }
  `,
  styles: `
    .legend { display: flex; align-items: center; gap: .4rem; margin-bottom: .5rem; }
    .dot { width: .9rem; height: .9rem; border-radius: 50%; margin-left: .6rem; }
    .dot.occupied, .room.occupied { background: var(--ok); }
    .dot.vacant, .room.vacant { background: var(--vacant); }
    h2 { font-size: 1rem; margin: 1rem 0 .4rem; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: .5rem; }
    .room { min-height: 56px; border: 0; border-radius: 12px; color: #fff; font-size: 1.15rem; font-weight: 700; }
    .room.vacant { color: var(--ink); }
    .err { color: var(--bad); }
  `,
})
export class Rooms {
  private sb = inject(SupabaseService);
  protected units = signal<Unit[]>([]);
  protected loading = signal(true);
  protected failed = signal(false);

  // Top floor first, like looking at the building from outside.
  protected floors = computed(() => {
    const byFloor = new Map<number, Unit[]>();
    for (const u of this.units()) byFloor.set(u.floor, [...(byFloor.get(u.floor) ?? []), u]);
    return [...byFloor.entries()].sort((a, b) => b[0] - a[0]).map(([floor, units]) => ({ floor, units }));
  });

  constructor() {
    this.sb.getUnits()
      .then(u => this.units.set(u))
      .catch(() => this.failed.set(true))
      .finally(() => this.loading.set(false));
  }
}
