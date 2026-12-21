import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Tenant, Unit } from '../../core/models';
import { SupabaseService, TenantSaveError } from '../../core/supabase.service';

@Component({
  selector: 'app-room-detail',
  imports: [DatePipe, DecimalPipe, FormsModule, TranslatePipe],
  template: `
    <header class="detail-header">
      <button class="back" type="button" (click)="back()">{{ 'common.back' | translate }}</button>
      @if (unit(); as currentUnit) {
        <h2>{{ 'rooms.detailTitle' | translate: { number: currentUnit.room_number } }}</h2>
      }
    </header>

    @if (loading()) {
      <p>{{ 'common.loading' | translate }}</p>
    } @else if (loadFailed()) {
      <p class="error">{{ 'common.error' | translate }}</p>
    } @else if (notFound()) {
      <p class="error">{{ 'rooms.notFound' | translate }}</p>
    } @else if (unit(); as currentUnit) {
      @if (tenant(); as activeTenant) {
        <section class="card">
          <h3>{{ activeTenant.name }}</h3>
          <dl>
            <dt>{{ 'tenant.phone' | translate }}</dt>
            <dd>
              @if (activeTenant.phone) {
                <a [href]="'tel:' + activeTenant.phone">{{ activeTenant.phone }}</a>
              } @else {
                {{ 'tenant.notProvided' | translate }}
              }
            </dd>
            <dt>{{ 'tenant.moveInDate' | translate }}</dt>
            <dd>
              @if (activeTenant.move_in_date) {
                {{ activeTenant.move_in_date | date: 'mediumDate' }}
              } @else {
                {{ 'tenant.notProvided' | translate }}
              }
            </dd>
            <dt>{{ 'tenant.deposit' | translate }}</dt>
            <dd>₹{{ activeTenant.deposit | number: '1.0-0': 'en-IN' }}</dd>
            <dt>{{ 'tenant.monthlyRent' | translate }}</dt>
            <dd>₹{{ activeTenant.monthly_rent | number: '1.0-0': 'en-IN' }}</dd>
            <dt>{{ 'tenant.rentDueDay' | translate }}</dt>
            <dd>{{ activeTenant.rent_due_day }}</dd>
          </dl>
          <button class="primary" type="button" disabled>{{ 'tenant.markAsPaid' | translate }}</button>
        </section>
      } @else {
        <form #tenantForm="ngForm" (ngSubmit)="save(tenantForm)" novalidate>
          <label>
            {{ 'tenant.name' | translate }}
            <input #nameField="ngModel" [(ngModel)]="formValues.name" name="name" required pattern=".*[^\\s].*"
              autocomplete="name" />
          </label>
          @if (nameField.invalid && nameField.touched) {
            <p class="field-error">{{ 'tenant.validation.required' | translate }}</p>
          }

          <label>
            {{ 'tenant.phone' | translate }}
            <input #phoneField="ngModel" [(ngModel)]="formValues.phone" name="phone" type="tel"
              inputmode="numeric" autocomplete="tel" required pattern="[0-9]{10}" />
          </label>
          @if (phoneField.invalid && phoneField.touched) {
            <p class="field-error">
              {{ phoneField.errors?.['required'] ? ('tenant.validation.required' | translate) : ('tenant.validation.phone' | translate) }}
            </p>
          }

          <label>
            {{ 'tenant.moveInDate' | translate }}
            <input #moveInField="ngModel" [(ngModel)]="formValues.moveInDate" name="moveInDate" type="date" required />
          </label>
          @if (moveInField.invalid && moveInField.touched) {
            <p class="field-error">{{ 'tenant.validation.required' | translate }}</p>
          }

          <label>
            {{ 'tenant.monthlyRent' | translate }}
            <input #rentField="ngModel" [(ngModel)]="formValues.monthlyRent" name="monthlyRent" type="number"
              inputmode="numeric" min="0" step="1" required />
          </label>
          @if (rentField.invalid && rentField.touched) {
            <p class="field-error">
              {{ rentField.errors?.['required'] ? ('tenant.validation.required' | translate) : ('tenant.validation.nonNegativeWholeRupees' | translate) }}
            </p>
          }

          <label>
            {{ 'tenant.deposit' | translate }}
            <input #depositField="ngModel" [(ngModel)]="formValues.deposit" name="deposit" type="number"
              inputmode="numeric" min="0" step="1" required />
          </label>
          @if (depositField.invalid && depositField.touched) {
            <p class="field-error">
              {{ depositField.errors?.['required'] ? ('tenant.validation.required' | translate) : ('tenant.validation.nonNegativeWholeRupees' | translate) }}
            </p>
          }

          <label>
            {{ 'tenant.rentDueDay' | translate }}
            <input #dueDayField="ngModel" [(ngModel)]="formValues.rentDueDay" name="rentDueDay" type="number"
              inputmode="numeric" min="1" max="28" step="1" required />
          </label>
          @if (dueDayField.invalid && dueDayField.touched) {
            <p class="field-error">
              {{ dueDayField.errors?.['required'] ? ('tenant.validation.required' | translate) : ('tenant.validation.rentDueDay' | translate) }}
            </p>
          }

          @if (saveError()) {
            <p class="error">{{ saveErrorKey() | translate }}</p>
          }
          <button class="primary save" type="submit" [disabled]="saving()">
            {{ (saving() ? 'tenant.saving' : 'tenant.save') | translate }}
          </button>
        </form>
      }
    }
  `,
  styles: `
    .detail-header { display: flex; align-items: center; gap: .75rem; margin-bottom: 1rem; }
    .detail-header h2 { margin: 0; font-size: 1.2rem; }
    .back { min-height: 48px; padding: .5rem .75rem; border: 1px solid var(--line); border-radius: 10px;
      background: var(--vacant); color: var(--ink); }
    .card { padding: 1rem; border: 1px solid var(--line); border-radius: 12px; background: var(--vacant); }
    .card h3 { margin: 0 0 .75rem; color: var(--ink); }
    dl { display: grid; grid-template-columns: 1fr auto; gap: .65rem 1rem; margin: 0 0 1rem; }
    dt { color: var(--muted); }
    dd { margin: 0; text-align: right; font-weight: 600; }
    dd a { color: var(--ink); }
    form { display: grid; gap: .5rem; }
    label { display: grid; gap: .3rem; color: var(--ink); font-weight: 600; }
    input { width: 100%; min-height: 48px; padding: .7rem; border: 1px solid var(--line); border-radius: 10px;
      font: inherit; font-size: 16px; }
    .field-error, .error { margin: 0 0 .4rem; color: var(--bad); }
    .primary { width: 100%; margin-top: .5rem; }
    .save { min-height: 56px; }
  `,
})
export class RoomDetail {
  private readonly sb = inject(SupabaseService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly unit = signal<Unit | null>(null);
  protected readonly tenant = signal<Tenant | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);
  protected readonly notFound = signal(false);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<'insert' | 'status' | 'rollback' | 'unknown' | null>(null);
  protected readonly saveErrorKey = signal('tenant.saveErrors.unknown');
  protected readonly formValues = {
    name: '',
    phone: '',
    moveInDate: localDateString(),
    monthlyRent: 0,
    deposit: 0,
    rentDueDay: 5,
  };

  constructor() {
    const unitId = this.route.snapshot.paramMap.get('unitId');
    if (!unitId) {
      this.notFound.set(true);
      this.loading.set(false);
      return;
    }

    Promise.all([this.sb.getUnit(unitId), this.sb.getActiveTenantForUnit(unitId)])
      .then(([unit, tenant]) => {
        if (!unit) {
          this.notFound.set(true);
          return;
        }
        this.unit.set(unit);
        this.tenant.set(tenant);
        this.formValues.monthlyRent = unit.default_rent;
      })
      .catch(() => this.loadFailed.set(true))
      .finally(() => this.loading.set(false));
  }

  protected back(): void {
    void this.router.navigateByUrl('/rooms');
  }

  protected async save(form: NgForm): Promise<void> {
    if (!form.valid || this.saving()) {
      form.control.markAllAsTouched();
      return;
    }

    const unit = this.unit();
    if (!unit) return;

    this.saving.set(true);
    this.saveError.set(null);
    try {
      await this.sb.addTenant({
        unit_id: unit.id,
        name: this.formValues.name.trim(),
        phone: this.formValues.phone,
        move_in_date: this.formValues.moveInDate,
        move_out_date: null,
        deposit: this.formValues.deposit,
        monthly_rent: this.formValues.monthlyRent,
        rent_due_day: this.formValues.rentDueDay,
        is_active: true,
      });
      await this.router.navigateByUrl('/rooms');
    } catch (error) {
      const kind = error instanceof TenantSaveError ? error.kind : 'unknown';
      this.saveError.set(kind);
      this.saveErrorKey.set(`tenant.saveErrors.${kind}`);
    } finally {
      this.saving.set(false);
    }
  }
}

function localDateString(): string {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}
