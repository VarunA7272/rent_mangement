import { Component, inject, signal } from '@angular/core';
import { MaintenanceRequest } from '../../core/models';
import { SupabaseService } from '../../core/supabase.service';

const ICONS: Record<string, string> = {
  plumbing: '🚿 Water / Plumbing', electrical: '💡 Light / Fan',
  cleaning: '🧹 Cleaning', appliance: '🔌 Appliance', other: '❓ Other',
};
const STATUS: Record<string, string> = {
  open: '🔴 New', in_progress: '🟡 Work started',
  resolved: '✅ Done', closed: '⚪ Closed',
};

@Component({
  selector: 'app-requests',
  template: `
    <h2>🔧 Complaints & Requests</h2>
    @if (loading()) { <p>Loading…</p> }
    @if (failed()) { <p class="err">Could not load. Check internet and try again.</p> }
    @for (r of requests(); track r.id) {
      <section class="card">
        <div class="head">
          <strong>{{ icon(r.category) }}</strong>
          <span class="status">{{ status(r.status) }}</span>
        </div>
        <p class="who">{{ r.tenant?.name ?? 'Tenant' }} • Room {{ r.unit?.room_number ?? '—' }}
          • {{ r.created_at.slice(0, 10) }}</p>
        @if (r.description) { <p>{{ r.description }}</p> }
        @if (r.landlord_note) { <p class="note">You said: {{ r.landlord_note }}</p> }
        @if (r.status === 'open' || r.status === 'in_progress') {
          <div class="row">
            <button (click)="update(r, 'in_progress', 'Coming today')">🛠 Coming today</button>
            <button (click)="update(r, 'in_progress', 'Coming tomorrow')">📅 Tomorrow</button>
            <button class="done" (click)="update(r, 'resolved', 'Fixed. Please check.')">✓ Done</button>
          </div>
        }
      </section>
    } @empty {
      @if (!loading()) { <p class="ok">🎉 No complaints. All good!</p> }
    }
  `,
  styles: `
    .card { background: #fff; border: 1px solid var(--line); border-radius: 14px;
      padding: 1rem; margin-bottom: .7rem; display: grid; gap: .4rem; }
    .head { display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
    .status { font-weight: 700; }
    .who { color: var(--muted); margin: 0; }
    .note { background: var(--vacant); border-radius: 8px; padding: .5rem .7rem; margin: 0; }
    .row { display: flex; gap: .5rem; flex-wrap: wrap; }
    .row button { flex: 1; min-height: 56px; font-size: 1rem; font-weight: 700;
      border-radius: 12px; border: 1px solid var(--line); background: #fff; padding: .5rem; }
    .row button.done { background: var(--ok); color: #fff; border: 0; }
    .err { color: var(--bad); } .ok { color: var(--ok); font-weight: 700; font-size: 1.1rem; }
  `,
})
export class Requests {
  private sb = inject(SupabaseService);
  protected requests = signal<MaintenanceRequest[]>([]);
  protected loading = signal(true);
  protected failed = signal(false);

  constructor() { void this.load(); }
  protected icon(c: string) { return ICONS[c] ?? c; }
  protected status(s: string) { return STATUS[s] ?? s; }

  private async load() {
    try { this.requests.set(await this.sb.getRequests()); }
    catch { this.failed.set(true); }
    finally { this.loading.set(false); }
  }
  protected async update(r: MaintenanceRequest, status: string, note: string) {
    try {
      await this.sb.updateRequest(r.id, status, note);
      await this.load();
    } catch { this.failed.set(true); }
  }
}
