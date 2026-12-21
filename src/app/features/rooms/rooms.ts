import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Tenant, Unit } from '../../core/models';
import { SupabaseService } from '../../core/supabase.service';

@Component({
  selector: 'app-rooms',
  imports: [RouterLink, TranslatePipe],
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
          <a class="room" [class.occupied]="u.status === 'occupied'" [class.vacant]="u.status === 'vacant'"
            [routerLink]="['/rooms', u.id]">
            <span>{{ u.room_number }}</span>
            @if (u.status === 'occupied') {
              @if (tenantNames().get(u.id); as tenantName) {
                <span class="tenant-name">{{ tenantName }}</span>
              }
            }
          </a>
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
    .room { min-height: 64px; display: flex; flex-direction: column; align-items: center; justify-content: center;
      border: 0; border-radius: 12px; color: var(--ink); font-size: 1.15rem; font-weight: 700; text-decoration: none; }
    .room.vacant { color: var(--ink); }
    .tenant-name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      font-size: .75rem; font-weight: 500; }
    .err { color: var(--bad); }
  `,
})
export class Rooms {
  private sb = inject(SupabaseService);
  protected units = signal<Unit[]>([]);
  protected tenants = signal<Tenant[]>([]);
  protected tenantNames = computed(() => new Map(this.tenants().map(tenant => [tenant.unit_id, tenant.name])));
  protected loading = signal(true);
  protected failed = signal(false);

  // Top floor first, like looking at the building from outside.
  protected floors = computed(() => {
    const byFloor = new Map<number, Unit[]>();
    for (const u of this.units()) byFloor.set(u.floor, [...(byFloor.get(u.floor) ?? []), u]);
    return [...byFloor.entries()].sort((a, b) => b[0] - a[0]).map(([floor, units]) => ({ floor, units }));
  });

  constructor() {
    Promise.all([this.sb.getUnits(), this.sb.getActiveTenants()])
      .then(([units, tenants]) => {
        this.units.set(units);
        this.tenants.set(tenants);
      })
      .catch(() => this.failed.set(true))
      .finally(() => this.loading.set(false));
  }
}
