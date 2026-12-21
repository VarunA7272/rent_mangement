import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Tenant, Unit } from '../../core/models';
import { SupabaseService } from '../../core/supabase.service';

@Component({
  selector: 'app-rooms',
  imports: [FormsModule, RouterLink, TranslatePipe],
  template: `
    <div class="legend">
      <span class="dot occupied"></span>{{ 'rooms.occupied' | translate }}
      <span class="dot vacant"></span>{{ 'rooms.vacant' | translate }}
    </div>
    @if (loading()) { <p>{{ 'common.loading' | translate }}</p> }
    @if (!loading() && units().length === 0) {
      <section class="setup">
        <h2>🏠 Add your rooms</h2>
        <p>Example: 6 floors, 6 rooms on each floor makes rooms 101 to 606.</p>
        <label>How many floors? <input type="number" inputmode="numeric" [(ngModel)]="floorCount" /></label>
        <label>Rooms on each floor? <input type="number" inputmode="numeric" [(ngModel)]="perFloor" /></label>
        <label>Rent for one room (₹) <input type="number" inputmode="numeric" [(ngModel)]="rent" /></label>
        <button class="primary" [disabled]="adding()" (click)="addRooms()">
          {{ adding() ? 'Adding…' : 'Add rooms' }}
        </button>
      </section>
    }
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
    .setup { background: #fff; border: 1px solid var(--line); border-radius: 14px;
      padding: 1rem; display: grid; gap: .8rem; }
    .setup label { display: grid; gap: .3rem; font-weight: 700; }
    .setup input { min-height: 56px; font-size: 1.2rem; padding: .7rem;
      border: 1px solid var(--line); border-radius: 10px; }
  `,
})
export class Rooms {
  private sb = inject(SupabaseService);
  protected units = signal<Unit[]>([]);
  protected tenants = signal<Tenant[]>([]);
  protected tenantNames = computed(() => new Map(this.tenants().map(tenant => [tenant.unit_id, tenant.name])));
  protected loading = signal(true);
  protected adding = signal(false);
  protected floorCount = 1;
  protected perFloor = 6;
  protected rent = 5000;
  protected failed = signal(false);

  // Top floor first, like looking at the building from outside.
  protected floors = computed(() => {
    const byFloor = new Map<number, Unit[]>();
    for (const u of this.units()) byFloor.set(u.floor, [...(byFloor.get(u.floor) ?? []), u]);
    return [...byFloor.entries()].sort((a, b) => b[0] - a[0]).map(([floor, units]) => ({ floor, units }));
  });

  protected async addRooms() {
    this.adding.set(true);
    try {
      await this.sb.addUnitsBulk(
        Math.max(1, Math.min(50, Math.round(this.floorCount))),
        Math.max(1, Math.min(50, Math.round(this.perFloor))),
        Math.max(0, Math.round(this.rent)));
      this.units.set(await this.sb.getUnits());
    } catch { this.failed.set(true); }
    finally { this.adding.set(false); }
  }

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
