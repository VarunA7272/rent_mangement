import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { inr } from '../../core/format';
import { Tenant, Unit } from '../../core/models';
import { SupabaseService } from '../../core/supabase.service';

type View = 'menu' | 'addFloor' | 'addRoom' | 'editRoom' | 'removeRoom' | 'removeFloor';

/**
 * Detailed room configuration: add/remove floors and rooms, edit a room.
 * Deletion is blocked when a tenant (active or old) or rent history
 * exists for the room, so records never vanish by mistake.
 */
@Component({
  selector: 'app-manage-rooms',
  imports: [FormsModule, RouterLink],
  template: `
    @if (loading()) { <p>Loading…</p> }
    @if (failed()) { <p class="err">Could not load. Check internet and try again.</p> }
    @if (message()) { <p class="msg" [class.warn]="messageWarn()">{{ message() }}</p> }

    @switch (view()) {
      @case ('menu') {
        <h2>⚙️ Manage rooms</h2>
        <p class="sub">{{ units().length }} rooms on {{ floors().length }} floor(s).
          What do you want to change?</p>
        <div class="menu">
          <button (click)="open('addFloor')">➕ Add a floor</button>
          <button (click)="open('addRoom')">➕ Add one room</button>
          <button (click)="open('editRoom')">✏️ Edit a room (number / rent)</button>
          <button class="danger" (click)="open('removeRoom')">🗑 Remove one room</button>
          <button class="danger" (click)="open('removeFloor')">🗑 Remove a full floor</button>
        </div>
        <a class="primary big alt" routerLink="/rooms">← Back to Rooms</a>
      }
      @case ('addFloor') {
        <h2>➕ Add a floor</h2>
        <p class="sub">Give full details — nothing is added until you confirm.</p>
        <label>Which floor number?
          <input type="number" inputmode="numeric" [ngModel]="newFloor()"
                 (ngModelChange)="newFloor.set($event)" /></label>
        <label>How many rooms on this floor?
          <input type="number" inputmode="numeric" min="1" max="50" [ngModel]="newFloorRooms()"
                 (ngModelChange)="newFloorRooms.set($event)" /></label>
        <label>First room number
          <input type="number" inputmode="numeric" [ngModel]="newFloorFirst()"
                 (ngModelChange)="newFloorFirst.set($event)" /></label>
        <label>Rent for each room (₹)
          <input type="number" inputmode="numeric" min="0" [ngModel]="newFloorRent()"
                 (ngModelChange)="newFloorRent.set($event)" /></label>
        <p class="preview">{{ addFloorPreview() }}</p>
        <div class="row">
          <button class="primary big alt" [disabled]="busy()" (click)="open('menu')">← Back</button>
          <button class="primary big" [disabled]="busy()" (click)="doAddFloor()">
            {{ busy() ? 'Adding…' : 'Add this floor ✓' }}</button>
        </div>
      }
      @case ('addRoom') {
        <h2>➕ Add one room</h2>
        <p class="sub">Which floor, what number, what rent?</p>
        <label>On which floor?
          <select [(ngModel)]="roomFloor">
            @for (f of floors(); track f) { <option [ngValue]="f">Floor {{ f }}</option> }
          </select></label>
        <label>Room number
          <input type="number" inputmode="numeric" [(ngModel)]="roomNumber" /></label>
        <label>Rent for this room (₹)
          <input type="number" inputmode="numeric" min="0" [(ngModel)]="roomRent" /></label>
        <div class="row">
          <button class="primary big alt" [disabled]="busy()" (click)="open('menu')">← Back</button>
          <button class="primary big" [disabled]="busy()" (click)="doAddRoom()">
            {{ busy() ? 'Adding…' : 'Add this room ✓' }}</button>
        </div>
      }
      @case ('editRoom') {
        <h2>✏️ Edit a room</h2>
        <p class="sub">First pick the floor, then the exact room.</p>
        <label>Which floor?
          <select [ngModel]="pickFloor()" (ngModelChange)="pickFloorChanged($event)">
            @for (f of floors(); track f) { <option [ngValue]="f">Floor {{ f }}</option> }
          </select></label>
        <label>Which room?
          <select [ngModel]="pickUnitId()" (ngModelChange)="pickUnitChanged($event)">
            @for (u of roomsOnPickFloor(); track u.id) {
              <option [ngValue]="u.id">Room {{ u.room_number }}{{ tenantLabel(u) }}</option>
            }
          </select></label>
        <label>Room number
          <input type="number" inputmode="numeric" [(ngModel)]="editNumber" /></label>
        <label>Rent for this room (₹)
          <input type="number" inputmode="numeric" min="0" [(ngModel)]="editRent" /></label>
        <div class="row">
          <button class="primary big alt" [disabled]="busy()" (click)="open('menu')">← Back</button>
          <button class="primary big" [disabled]="busy() || !pickUnitId()" (click)="doEditRoom()">
            {{ busy() ? 'Saving…' : 'Save changes ✓' }}</button>
        </div>
      }
      @case ('removeRoom') {
        <h2>🗑 Remove one room</h2>
        <p class="sub">Pick the floor, then the exact room. Rooms with a tenant
          or rent history cannot be removed.</p>
        <label>Which floor?
          <select [ngModel]="pickFloor()" (ngModelChange)="pickFloorChanged($event)">
            @for (f of floors(); track f) { <option [ngValue]="f">Floor {{ f }}</option> }
          </select></label>
        <label>Which room?
          <select [ngModel]="pickUnitId()" (ngModelChange)="pickUnitChanged($event)">
            @for (u of roomsOnPickFloor(); track u.id) {
              <option [ngValue]="u.id">Room {{ u.room_number }}{{ tenantLabel(u) }}</option>
            }
          </select></label>
        @if (confirming() && pickedUnit(); as u) {
          <p class="msg warn">Remove Room {{ u.room_number }} on Floor {{ u.floor }}?
            This cannot be undone.</p>
          <div class="row">
            <button class="primary big alt" [disabled]="busy()" (click)="confirming.set(false)">
              No, keep it</button>
            <button class="primary big del" [disabled]="busy()" (click)="doRemoveRoom()">
              {{ busy() ? 'Removing…' : 'Yes, remove' }}</button>
          </div>
        } @else {
          <div class="row">
            <button class="primary big alt" [disabled]="busy()" (click)="open('menu')">← Back</button>
            <button class="primary big del" [disabled]="busy() || !pickUnitId()"
                    (click)="checkRemoveRoom()">Remove this room</button>
          </div>
        }
      }
      @case ('removeFloor') {
        <h2>🗑 Remove a full floor</h2>
        <p class="sub">Pick the exact floor. We check every room first —
          if any room has a tenant or rent history, the floor stays.</p>
        <label>Which floor?
          <select [(ngModel)]="dropFloor">
            @for (f of floorSummaries(); track f.floor) {
              <option [ngValue]="f.floor">Floor {{ f.floor }} — {{ f.total }} room(s),
                {{ f.occupied }} occupied</option>
            }
          </select></label>
        @if (confirming()) {
          <p class="msg warn">Remove Floor {{ dropFloor }} and all its rooms?
            This cannot be undone.</p>
          <div class="row">
            <button class="primary big alt" [disabled]="busy()" (click)="confirming.set(false)">
              No, keep it</button>
            <button class="primary big del" [disabled]="busy()" (click)="doRemoveFloor()">
              {{ busy() ? 'Removing…' : 'Yes, remove floor' }}</button>
          </div>
        } @else {
          <div class="row">
            <button class="primary big alt" [disabled]="busy()" (click)="open('menu')">← Back</button>
            <button class="primary big del" [disabled]="busy()" (click)="checkRemoveFloor()">
              Remove this floor</button>
          </div>
        }
      }
    }
  `,
  styles: `
    h2 { margin: .2rem 0 .3rem; }
    .sub { color: var(--muted); margin: 0 0 1rem; }
    .menu { display: grid; gap: .55rem; }
    .menu button { min-height: 58px; border-radius: 14px; border: 2px solid var(--ink);
      background: #fff; color: var(--ink); font-size: 1rem; font-weight: 700;
      text-align: left; padding: 0 1rem; }
    .menu button.danger { border-color: var(--bad); color: var(--bad); }
    label { display: grid; gap: .3rem; font-weight: 700; margin-bottom: .8rem; }
    input, select { min-height: 56px; padding: .7rem; border: 1px solid var(--line);
      border-radius: 12px; font: inherit; font-size: 1.1rem; background: #fff; width: 100%; }
    .preview { background: #fff; border: 1px dashed #8fb0c4; border-radius: 14px;
      padding: .9rem; font-size: 1.05rem; }
    .big { display: block; width: 100%; text-align: center; text-decoration: none;
      min-height: 58px; margin-top: .6rem; }
    .big.alt { background: #fff; color: var(--ink); border: 2px solid var(--ink); }
    .big.del { background: var(--bad); }
    .row { display: flex; gap: .5rem; } .row > * { flex: 1; }
    .msg { border-radius: 12px; padding: .8rem; font-weight: 600; background: #e3f2e7; color: #1e5c38; }
    .msg.warn { background: #fdecea; color: #6b130e; }
    .err { color: var(--bad); font-weight: 600; }
  `,
})
export class ManageRooms {
  private sb = inject(SupabaseService);
  private router = inject(Router);

  protected view = signal<View>('menu');
  protected loading = signal(true);
  protected failed = signal(false);
  protected busy = signal(false);
  protected confirming = signal(false);
  protected message = signal('');
  protected messageWarn = signal(false);
  protected units = signal<Unit[]>([]);
  protected tenants = signal<Tenant[]>([]);

  protected floors = computed(() =>
    [...new Set(this.units().map(u => u.floor))].sort((a, b) => b - a));
  protected floorSummaries = computed(() => this.floors().map(floor => {
    const rooms = this.units().filter(u => u.floor === floor);
    return { floor, total: rooms.length,
             occupied: rooms.filter(u => u.status === 'occupied').length };
  }));
  private tenantByUnit = computed(() =>
    new Map(this.tenants().map(t => [t.unit_id, t.name])));

  // add floor form
  protected newFloor = signal(1);
  protected newFloorRooms = signal(3);
  protected newFloorFirst = signal(101);
  protected newFloorRent = signal(5000);
  protected addFloorPreview = computed(() => {
    const count = Math.max(1, Math.min(50, Math.round(this.newFloorRooms() || 1)));
    const first = Math.round(this.newFloorFirst() || 0);
    return `Preview: Floor ${Math.round(this.newFloor() || 0)} with rooms ${first} to ` +
      `${first + count - 1} · ${inr(Math.max(0, this.newFloorRent() || 0))} each`;
  });

  // add room form
  protected roomFloor = 1;
  protected roomNumber: number | null = null;
  protected roomRent = 5000;

  // edit / remove pickers
  protected pickFloor = signal<number | null>(null);
  protected pickUnitId = signal<string | null>(null);
  protected roomsOnPickFloor = computed(() =>
    this.units().filter(u => u.floor === this.pickFloor())
      .sort((a, b) => a.room_number - b.room_number));
  protected pickedUnit = computed(() =>
    this.units().find(u => u.id === this.pickUnitId()) ?? null);
  protected editNumber: number | null = null;
  protected editRent: number | null = null;

  // remove floor form
  protected dropFloor: number | null = null;

  constructor() { void this.load(); }

  private async load() {
    try {
      const [units, tenants] = await Promise.all(
        [this.sb.getUnits(), this.sb.getActiveTenants()]);
      this.units.set(units);
      this.tenants.set(tenants);
      this.resetDefaults();
    } catch { this.failed.set(true); }
    finally { this.loading.set(false); }
  }

  private resetDefaults() {
    const floors = this.floors();
    const next = (floors.length ? Math.max(...floors) : 0) + 1;
    this.newFloor.set(next);
    this.newFloorFirst.set(next * 100 + 1);
    this.roomFloor = floors[0] ?? 1;
    this.dropFloor = floors[0] ?? null;
    this.pickFloor.set(floors[0] ?? null);
    this.pickUnitChanged(this.roomsOnPickFloor()[0]?.id ?? null);
  }

  protected tenantLabel(u: Unit): string {
    const name = this.tenantByUnit().get(u.id);
    return name ? ` — ${name} staying` : ' — vacant';
  }

  protected open(view: View) {
    this.view.set(view);
    this.confirming.set(false);
    this.message.set('');
    if (view !== 'menu') this.resetDefaults();
  }

  protected pickFloorChanged(floor: number) {
    this.pickFloor.set(floor);
    this.confirming.set(false);
    this.pickUnitChanged(this.roomsOnPickFloor()[0]?.id ?? null);
  }

  protected pickUnitChanged(id: string | null) {
    this.pickUnitId.set(id);
    this.confirming.set(false);
    const unit = this.units().find(u => u.id === id);
    this.editNumber = unit?.room_number ?? null;
    this.editRent = unit?.default_rent ?? null;
  }

  private say(text: string, warn = false) {
    this.message.set(text);
    this.messageWarn.set(warn);
  }

  private async done(text: string) {
    await this.router.navigate(['/rooms'], { queryParams: { msg: text } });
  }

  private validRoomNumber(n: number | null): n is number {
    return n !== null && Number.isInteger(n) && n > 0;
  }

  protected async doAddFloor() {
    const floor = Math.round(this.newFloor() || 0);
    const count = Math.max(1, Math.min(50, Math.round(this.newFloorRooms() || 1)));
    const first = Math.round(this.newFloorFirst() || 0);
    const rent = Math.max(0, Math.round(this.newFloorRent() || 0));
    if (floor < 0 || floor > 50) return this.say('Floor number must be between 0 and 50.', true);
    if (!this.validRoomNumber(first)) return this.say('Please write the first room number.', true);
    if (this.floors().includes(floor)) return this.say(`⚠️ Floor ${floor} already exists.`, true);
    const wanted = Array.from({ length: count }, (_, i) => first + i);
    const clash = wanted.find(n => this.units().some(u => u.room_number === n));
    if (clash !== undefined)
      return this.say(`⚠️ Room ${clash} already exists. Change the first room number.`, true);
    this.busy.set(true);
    try {
      await this.sb.addFloorUnits(floor, first, count, rent);
      await this.done(`✓ Floor ${floor} added: rooms ${first} to ${first + count - 1}.`);
    } catch { this.say('Could not add the floor. Check internet and try again.', true); }
    finally { this.busy.set(false); }
  }

  protected async doAddRoom() {
    const rent = Math.max(0, Math.round(this.roomRent || 0));
    if (!this.validRoomNumber(this.roomNumber))
      return this.say('Please write the room number.', true);
    if (this.units().some(u => u.room_number === this.roomNumber))
      return this.say(`⚠️ Room ${this.roomNumber} already exists. Pick another number.`, true);
    this.busy.set(true);
    try {
      await this.sb.addUnit(this.roomFloor, this.roomNumber, rent);
      await this.done(`✓ Room ${this.roomNumber} added on Floor ${this.roomFloor} at ${inr(rent)}.`);
    } catch { this.say('Could not add the room. Check internet and try again.', true); }
    finally { this.busy.set(false); }
  }

  protected async doEditRoom() {
    const unit = this.pickedUnit();
    if (!unit) return;
    const rent = Math.max(0, Math.round(this.editRent || 0));
    if (!this.validRoomNumber(this.editNumber))
      return this.say('Please write the room number.', true);
    if (this.units().some(u => u.id !== unit.id && u.room_number === this.editNumber))
      return this.say(`⚠️ Room ${this.editNumber} already exists. Pick another number.`, true);
    this.busy.set(true);
    try {
      await this.sb.updateUnit(unit.id, this.editNumber, rent);
      await this.done(`✓ Room ${this.editNumber} saved. Rent ${inr(rent)}.`);
    } catch { this.say('Could not save. Check internet and try again.', true); }
    finally { this.busy.set(false); }
  }

  protected async checkRemoveRoom() {
    const unit = this.pickedUnit();
    if (!unit) return;
    this.busy.set(true);
    try {
      const reasons = await this.sb.unitBlockReasons([unit.id]);
      const reason = reasons.get(unit.id);
      if (reason) this.say(`🚫 Cannot remove Room ${unit.room_number} — ${reason}`, true);
      else { this.message.set(''); this.confirming.set(true); }
    } catch { this.say('Could not check. Check internet and try again.', true); }
    finally { this.busy.set(false); }
  }

  protected async doRemoveRoom() {
    const unit = this.pickedUnit();
    if (!unit) return;
    this.busy.set(true);
    try {
      await this.sb.deleteUnits([unit.id]);
      await this.done(`✓ Room ${unit.room_number} removed from Floor ${unit.floor}.`);
    } catch { this.say('Could not remove the room. Check internet and try again.', true); }
    finally { this.busy.set(false); }
  }

  protected async checkRemoveFloor() {
    if (this.dropFloor === null) return;
    const rooms = this.units().filter(u => u.floor === this.dropFloor);
    this.busy.set(true);
    try {
      const reasons = await this.sb.unitBlockReasons(rooms.map(u => u.id));
      const blocked = rooms.filter(u => reasons.has(u.id));
      if (blocked.length) {
        const list = blocked.map(u => {
          const name = this.tenantByUnit().get(u.id);
          return `Room ${u.room_number}${name ? ` (${name})` : ''}`;
        }).join(', ');
        this.say(`🚫 Cannot remove Floor ${this.dropFloor} — ${list} ` +
          `${blocked.length === 1 ? 'has' : 'have'} a tenant or rent history.`, true);
      } else { this.message.set(''); this.confirming.set(true); }
    } catch { this.say('Could not check. Check internet and try again.', true); }
    finally { this.busy.set(false); }
  }

  protected async doRemoveFloor() {
    if (this.dropFloor === null) return;
    const rooms = this.units().filter(u => u.floor === this.dropFloor);
    this.busy.set(true);
    try {
      await this.sb.deleteUnits(rooms.map(u => u.id));
      await this.done(`✓ Floor ${this.dropFloor} and its ${rooms.length} room(s) removed.`);
    } catch { this.say('Could not remove the floor. Check internet and try again.', true); }
    finally { this.busy.set(false); }
  }
}
