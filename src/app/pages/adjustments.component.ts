import { Component, ElementRef, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../core/auth.service';
import { ApiService, Payroll } from '../core/api.service';
import { todayKey } from '../core/time-format';

const fmt = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

import { PeriodSelectComponent } from './period-select.component';

@Component({
    selector: 'app-adjustments',
    imports: [DecimalPipe, FormsModule, PeriodSelectComponent],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
    <section class="card pay-filters">
      <h3>Extra earnings and deductions</h3>
      <div class="filters">
        <app-period-select [month]="month" (pick)="month = $event.key; load()" />
      <label>Pay month <input type="month" [(ngModel)]="month" (change)="load()" /></label>
      </div>
      @if (error()) { <div class="error">{{ error() }}</div> }
      @if (data(); as d) {
        <table class="plain">
          <thead><tr><th>Employee</th><th>Extra earnings</th><th>Other deductions</th><th></th></tr></thead>
          <tbody>
            @for (r of d.rows; track r.userId) {
              <tr>
                <td><b>{{ r.name }}</b></td>
                <td>{{ r.additions | number: '1.2-2' }}</td>
                <td>{{ r.otherDeductions | number: '1.2-2' }}</td>
                <td><button class="btn small" type="button" (click)="toggle(r.userId)">{{ openId() === r.userId ? 'Close' : 'Add / edit' }}{{ r.adjustments.length ? ' (' + r.adjustments.length + ')' : '' }}</button></td>
              </tr>
              @if (openId() === r.userId) {
                <tr class="adj-row">
                  <td colspan="4">
                    <div class="adj-box">
                      <strong>Extra earnings and deductions for {{ r.name }} · {{ fmt(d.from) }} – {{ fmt(d.to) }}</strong>
                      @if (r.adjustments.length) {
                        <ul class="adj-list">
                          @for (a of r.adjustments; track a.id) {
                            <li>
                              <span class="badge" [class]="a.type === 'earning' ? 'present' : 'absent'">{{ a.type === 'earning' ? 'Earning' : 'Deduction' }}</span>
                              @if (a.date) { <span class="muted">{{ fmt(a.date) }}</span> } @else { <span class="muted">Whole month</span> }
                              <span>{{ a.label }}@if (a.repeat) { <span class="badge">Every month</span> }@if (a.note) { <span class="muted"> · {{ a.note }}</span> }</span>
                              <span class="amt" [class.pos]="a.type === 'earning'" [class.neg]="a.type === 'deduction'">
                                {{ a.type === 'earning' ? '+' : '−' }}{{ a.amount | number: '1.2-2' }}
                              </span>
                              @if (!a.id) { <span class="muted">automatic</span> } @else if (auth.can('payroll_edit')) { <button class="btn" (click)="remove(a.id)">Remove</button> }
                            </li>
                          }
                        </ul>
                      } @else {
                        <p class="muted" style="margin:6px 0">Nothing added for this month yet.</p>
                      }
                      @if (auth.can('payroll_edit')) {
                      <form class="adj-form" (ngSubmit)="add(r.userId)">
                        @if (!d.custom) {
                          <label>For
                            <select name="when" [(ngModel)]="form.when">
                              <option value="month">Whole month ({{ monthName(d.month) }})</option>
                              <option value="date">A specific date</option>
                            </select>
                          </label>
                        }
                        @if (d.custom || form.when === 'date') {
                          <label>Date
                            <input name="date" type="date" [min]="d.from" [max]="d.to" [(ngModel)]="form.date" required />
                          </label>
                        }
                        <label>Type
                          <select name="type" [(ngModel)]="form.type">
                            <option value="earning">Add to salary (earning)</option>
                            <option value="deduction">Subtract from salary (deduction)</option>
                          </select>
                        </label>
                        <label>Item
                          <input name="label" [(ngModel)]="form.label" list="adj-names" placeholder="e.g. Overtime, Advance" maxlength="60" required />
                        </label>
                        <label>Amount ({{ d.currency }})
                          <input name="amount" type="number" min="0.01" step="0.01" [(ngModel)]="form.amount" required />
                        </label>
                        <label class="wide">Narration (what is it for?)
                          <input name="note" [(ngModel)]="form.note" maxlength="300" placeholder="e.g. 3 extra hours for the stock count" required />
                        </label>
                        <label><input type="checkbox" name="repeat" [(ngModel)]="repeat" /> Repeat every month, starting {{ month }}</label>
                        <button class="btn primary" type="submit" [disabled]="busy()">Add</button>
                      </form>
                      }
                      <datalist id="adj-names">
                        @for (n of form.type === 'earning' ? earningNames : deductionNames; track n) { <option [value]="n"></option> }
                      </datalist>
                      @if (formError()) { <div class="error">{{ formError() }}</div> }
                    </div>
                  </td>
                </tr>
              }
            } @empty { <tr><td colspan="4" class="muted">No active staff</td></tr> }
          </tbody>
        </table>
      }
    </section>
  `
})
export class AdjustmentsComponent implements OnChanges {
  @Input() userId = '';
  auth = inject(AuthService);
  private api = inject(ApiService);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  fmt = fmt;
  @Input() month = '';
  @Output() monthChange = new EventEmitter<string>();
  @Output() changed = new EventEmitter<void>(); // items were (re)loaded
  data = signal<Payroll | null>(null);
  error = signal('');
  busy = signal(false);
  openId = signal('');
  formError = signal('');
  repeat = false;
  form = { when: 'month' as 'month' | 'date', date: '', type: 'earning' as 'earning' | 'deduction', label: '', amount: null as number | null, note: '' };
  earningNames = ['Overtime', 'Incentive', 'Bonus', 'Allowance', 'Commission'];
  deductionNames = ['Advance', 'Loan repayment', 'Fine', 'Damage recovery'];

  ngOnChanges(changes: SimpleChanges) {
    if (changes['userId'] || this.month !== this.data()?.month) this.load();
  }

  load() {
    this.error.set('');
    if (this.month) this.monthChange.emit(this.month);
    this.api.payroll({ ...(this.month ? { month: this.month } : {}), userId: this.userId }).subscribe({
      next: (d) => { this.data.set(d); this.month = this.month || d.month; this.monthChange.emit(this.month); this.changed.emit(); },
      error: (e) => this.error.set(e.error?.message || 'Could not load the items'),
    });
  }

  // opened from a row of Month review: that person, that date, in the pay month it belongs to
  openFor(userId: string, date: string, month: string) {
    if (month !== this.month) { this.month = month; this.load(); }
    this.openId.set(userId);
    this.formError.set('');
    this.form.when = 'date';
    this.form.date = date;
    this.host.nativeElement.scrollIntoView({ behavior: 'smooth' });
  }

  toggle(id: string) {
    this.openId.set(this.openId() === id ? '' : id);
    this.formError.set('');
    this.form.date = this.defaultDate();
  }

  // today if it is inside the period on screen, otherwise the last day of the period
  private defaultDate() {
    const d = this.data();
    const today = todayKey();
    if (!d) return today;
    return today < d.from ? d.from : today > d.to ? d.to : today;
  }

  add(userId: string) {
    const amount = Number(this.form.amount);
    const d = this.data()!;
    const byMonth = !d.custom && this.form.when === 'month'; // no particular day: counts in this whole pay month
    if (!byMonth && !this.form.date) return this.formError.set('Choose the date');
    if (!byMonth && (this.form.date < d.from || this.form.date > d.to)) return this.formError.set(`The date must be inside this period (${fmt(d.from)} – ${fmt(d.to)})`);
    if (!this.form.label.trim()) return this.formError.set('Enter an item name, e.g. Overtime or Advance');
    if (!this.form.note.trim()) return this.formError.set('Write a short narration');
    if (!Number.isFinite(amount) || amount <= 0) return this.formError.set('Amount must be more than 0');
    this.formError.set('');
    this.busy.set(true);
    this.api.addAdjustment({
      user: userId, ...(this.repeat ? { month: d.month, repeat: true } : byMonth ? { month: d.month } : { date: this.form.date }), type: this.form.type,
      label: this.form.label.trim(), amount, note: this.form.note.trim(),
    }).subscribe({
      next: () => {
        this.repeat = false;
        this.form = { ...this.form, label: '', amount: null, note: '' }; // keep the date / month choice and type for quick repeat entry
        this.busy.set(false);
        this.load();
      },
      error: (e) => { this.formError.set(e.error?.message || 'Could not save'); this.busy.set(false); },
    });
  }

  monthName(key: string) {
    const m = /^(\d{4})-(\d{2})$/.exec(key || '');
    return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : key;
  }

  remove(id: string) {
    if (!confirm('Remove this item?')) return;
    this.api.deleteAdjustment(id, this.month).subscribe({
      next: () => this.load(),
      error: (e) => this.formError.set(e.error?.message || 'Could not remove'),
    });
  }
}
