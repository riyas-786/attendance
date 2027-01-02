import { Component, EventEmitter, Input, Output, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, PayPeriodInfo } from '../core/api.service';
import { todayKey } from '../core/time-format';

export type PayPeriodChoice = PayPeriodInfo['current'];

// "Pay period" select: current or previous, using the start day from Settings
@Component({
    selector: 'app-period-select',
    imports: [FormsModule],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
    <label>Pay period
      <span class="period-nav">
        <button class="btn" type="button" aria-label="Previous period" [disabled]="!periods().length || index() === periods().length - 1" (click)="choose(index() < 0 ? 1 : index() + 1)">‹</button>
        <select [ngModel]="index()" (ngModelChange)="choose($event)" [disabled]="!periods().length" aria-label="Pay period">
          <option [ngValue]="-1" disabled>Other</option>
          @for (p of periods(); track p.key; let i = $index) { <option [ngValue]="i">{{ name(p, i) }}</option> }
        </select>
        <button class="btn" type="button" aria-label="Next period" [disabled]="index() === 0" (click)="choose(index() < 0 ? 0 : index() - 1)">›</button>
      </span>
    </label>
  `
})
export class PeriodSelectComponent {
  @Input() month = '';
  @Input() from = '';
  @Input() to = '';
  @Input() untilToday = false; // for reports: the running period stops at today
  @Output() pick = new EventEmitter<PayPeriodChoice>();
  periods = signal<PayPeriodChoice[]>([]);

  constructor() {
    inject(ApiService).payPeriod().subscribe({ next: (p) => this.periods.set(back(p.current, 24)), error: () => {} });
  }

  index() {
    return this.periods().findIndex((x, i) =>
      this.month ? x.key === this.month : x.from === this.from && (x.to === this.to || (i === 0 && this.to <= x.to)));
  }

  name(p: PayPeriodChoice, i: number) {
    const show = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' });
    return `${i === 0 ? 'Current: ' : i === 1 ? 'Previous: ' : ''}${show(p.from)} – ${show(p.to)}`;
  }

  choose(i: number) {
    const p = this.periods()[i];
    if (!p) return;
    const today = todayKey();
    this.pick.emit(this.untilToday && p.to > today ? { ...p, to: today } : p);
  }
}

// the current period and the ones before it, each one month earlier
function back(current: PayPeriodChoice, count: number): PayPeriodChoice[] {
  const [y, m, d] = current.from.split('-').map(Number);
  const [ky, km] = current.key.split('-').map(Number);
  const iso = (year: number, month: number, day: number) => new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
  return Array.from({ length: count }, (_, i) => ({
    ...current,
    from: iso(y, m - 1 - i, d),
    to: iso(y, m - i, d - 1),
    key: iso(ky, km - 1 - i, 1).slice(0, 7),
  }));
}
