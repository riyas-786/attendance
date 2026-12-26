import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ApiService, AttendanceRecord } from '../core/api.service';
import { todayKey } from '../core/time-format';

type Mark = 'present' | 'absent' | 'leave' | 'unpaid';
const CYCLE: Mark[] = ['present', 'absent', 'leave', 'unpaid'];
const LABEL: Record<string, string> = { present: 'Present', late: 'Late', absent: 'Absent', leave: 'Paid leave', unpaid: 'Unpaid leave', off: 'Off', none: '–' };
const COLOR: Record<string, string> = { present: '#16a34a', late: '#ca8a04', absent: '#dc2626', leave: '#2563eb', unpaid: '#ea580c', off: '#6b7280', none: '#6b7280' };

@Component({
  selector: 'app-review-calendar',
  standalone: true,
  imports: [FormsModule],
  styles: [`
    .grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; }
    .head { text-align: center; font-weight: 600; font-size: 12px; }
    .day { min-height: 62px; border: 1px solid #8884; border-radius: 8px; background: none; color: inherit; font: inherit; font-size: 12px; cursor: pointer; padding: 4px 2px; overflow-wrap: anywhere; }
    .day:disabled { cursor: default; opacity: .6; }
    .day b { display: block; }
    .day.changed { border: 2px dashed currentColor; }
    .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: end; margin-top: 12px; }
  `],
  template: `
    <section class="card">
      <h3>Calendar</h3>
      <p class="muted">Click a date to change it: Present → Absent → Paid leave → Unpaid leave. Then press Save.</p>
      <div class="grid">
        @for (w of week; track w) { <div class="head">{{ w }}</div> }
        @for (b of blanks(); track $index) { <div></div> }
        @for (c of cells(); track c.date) {
          <button type="button" class="day" [class.changed]="!!changes[c.date]" [disabled]="c.locked || busy()" (click)="cycle(c)"
            [style.background-color]="color[c.mark] + '22'">
            {{ c.label }}<b [style.color]="color[c.mark]">{{ text[c.mark] }}</b>{{ c.extra }}
          </button>
        }
      </div>
      <div class="row">
        <button class="btn primary" type="button" [disabled]="busy() || !count()" (click)="save()">Save {{ count() || '' }} change(s)</button>
        <button class="btn" type="button" [disabled]="busy() || !count()" (click)="changes = {}">Undo</button>
        <span>{{ msg() }}</span>
      </div>
    </section>

    @if (info().offType === 'monthly') {
      <section class="card">
        <h3>Days off: {{ offs().length }} of {{ info().monthlyOffs }} used</h3>
        <div class="row">
          <label>Date <input type="date" [min]="from" [max]="to" [(ngModel)]="offDate" /></label>
          <button class="btn primary" type="button" [disabled]="busy() || !offDate" (click)="setOff(offDate, true)">Mark day off</button>
        </div>
        @for (d of offs(); track d) { <div class="row"><span>{{ d }}</span><button class="btn small" type="button" [disabled]="busy()" (click)="setOff(d, false)">Remove</button></div> }
        @if (info().payType === 'monthly' && offs().length < (info().monthlyOffs || 0)) {
          <div class="row">
            <label>Extra pay for unused off(s) <input type="number" min="0" [(ngModel)]="unusedPay" /></label>
            <button class="btn" type="button" [disabled]="busy() || !unusedPay" (click)="payUnused()">Approve and pay</button>
          </div>
        }
        <p>{{ msg() }}</p>
      </section>
    }

    <section class="card">
      <h3>Overtime and double duty</h3>
      <div class="row">
        <label>Date
          <select [(ngModel)]="otDate">
            <option value="">Select a worked day</option>
            @for (c of workedDays(); track c.date) { <option [value]="c.date">{{ c.label }}</option> }
          </select>
        </label>
        <label>OT hours <input type="number" min="0.5" max="16" step="0.5" [(ngModel)]="hours" /></label>
        <button class="btn primary" type="button" [disabled]="busy() || !otDate || !hours" (click)="extra(otDate, 'hourly')">Add OT</button>
        <button class="btn" type="button" [disabled]="busy() || !otDate" (click)="extra(otDate, 'double')">Double duty</button>
        <span>{{ msg() }}</span>
      </div>
      @for (c of cells(); track c.date) {
        @if (c.extra && !c.off) { <div class="row"><span>{{ c.label }}: <b>{{ c.extra }}</b></span><button class="btn small" type="button" [disabled]="busy()" (click)="extra(c.date, '')">Remove</button></div> }
      }
    </section>
  `,
})
export class ReviewCalendarComponent implements OnChanges {
  @Input() userId = '';
  @Input() person: unknown;
  offDate = '';
  unusedPay: number | null = null;
  @Input() from = '';
  @Input() to = '';
  @Input() records: AttendanceRecord[] = [];
  @Input() isOff: (date: string) => boolean = () => false;
  @Input() start = '09:00';
  @Input() hoursPerDay = 8;
  @Output() saved = new EventEmitter<void>();
  private api = inject(ApiService);
  week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  text = LABEL;
  color = COLOR;
  changes: Record<string, Mark> = {};
  otDate = '';
  hours: number | null = null;
  busy = signal(false);
  msg = signal('');

  ngOnChanges(c: SimpleChanges) {
    if (c['userId'] || c['from'] || c['to']) { this.changes = {}; this.otDate = ''; this.msg.set(''); }
  }

  info() { return (this.person || {}) as { offType?: string; monthlyOffs?: number; offDates?: string[]; payType?: string }; }
  offs() { return (this.info().offDates || []).filter((d) => d >= this.from && d <= this.to); }

  async setOff(date: string, on: boolean) {
    await this.run(() => firstValueFrom(this.api.offDay({ userId: this.userId, date, on, from: this.from, to: this.to })));
    this.offDate = '';
  }

  // an earning for the pay month this period ends in, added only when the admin approves it
  async payUnused() {
    await this.run(() => firstValueFrom(this.api.addAdjustment({ user: this.userId, month: this.to.slice(0, 7), type: 'earning', label: 'Unused day off', amount: this.unusedPay!, note: `Approved for ${this.from} to ${this.to}` } as never)));
    this.unusedPay = null;
  }

  private async run(call: () => Promise<unknown>) {
    this.busy.set(true);
    try {
      await call();
      this.msg.set('Saved');
    } catch (e) {
      this.msg.set((e as { error?: { message?: string } }).error?.message || 'Could not save');
    } finally {
      this.busy.set(false);
      this.saved.emit();
    }
  }

  blanks() { return this.from ? Array((new Date(`${this.from}T00:00:00Z`).getUTCDay() + 6) % 7) : []; }
  count() { return Object.keys(this.changes).length; }

  cells() {
    const list = [];
    const today = todayKey();
    for (let t = Date.parse(this.from); t <= Date.parse(this.to); t += 86400000) {
      const date = new Date(t).toISOString().slice(0, 10);
      const rec = this.records.find((r) => r.date === date && r.user?._id === this.userId);
      const x = rec as unknown as { status?: string; leaveType?: string; extraType?: string; extraHours?: number; sessions?: unknown[] } | undefined;
      const off = this.isOff(date);
      const saved = !x ? (off ? 'off' : date < today ? 'absent' : 'none') : x.status === 'leave' && x.leaveType === 'unpaid' ? 'unpaid' : x.status || 'present';
      list.push({
        date, off, saved, worked: !!x?.sessions?.length && !['leave', 'absent'].includes(saved),
        mark: this.changes[date] || saved,
        label: new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
        extra: x?.extraType === 'double' ? 'Double duty' : x?.extraType === 'hourly' ? `OT ${x.extraHours} h` : off && x?.sessions?.length ? 'Off-day work' : '',
        // future days, and off days already worked (approved on Payroll), are not changed here
        locked: date > today || (off && !!x),
      });
    }
    return list;
  }

  workedDays() { return this.cells().filter((c) => c.worked && !c.off); }

  cycle(c: { date: string; saved: string; off: boolean }) {
    const current: string = this.changes[c.date] || (c.saved === 'late' ? 'present' : c.saved);
    const next = c.off ? (current === 'off' ? 'present' : 'off') : CYCLE[(CYCLE.indexOf(current as Mark) + 1) % CYCLE.length];
    const original = c.saved === 'late' ? 'present' : c.saved;
    if (next === original || next === 'off') delete this.changes[c.date];
    else this.changes[c.date] = next as Mark;
  }

  async save() {
    this.busy.set(true);
    try {
      for (const c of this.cells()) {
        const mark = this.changes[c.date];
        if (!mark) continue;
        const [y, m, d] = c.date.split('-').map(Number);
        const [h, min] = this.start.split(':').map(Number);
        const inAt = new Date(y, m - 1, d, h, min);
        const hasTimes = this.records.some((r) => r.date === c.date && r.user?._id === this.userId && (r as unknown as { sessions?: unknown[] }).sessions?.length);
        await firstValueFrom(this.api.manual({
          userId: this.userId,
          date: c.date,
          status: mark === 'unpaid' ? 'leave' : mark,
          halfDay: false,
          ...(mark === 'leave' || mark === 'unpaid' ? { leaveType: mark === 'unpaid' ? 'unpaid' as const : 'annual' as const } : {}),
          // a day with no times gets the normal duty times
          ...(mark === 'present' && !hasTimes ? { sessions: [{ in: inAt.toISOString(), out: new Date(inAt.getTime() + this.hoursPerDay * 3600000).toISOString() }] } : {}),
        }));
        delete this.changes[c.date];
      }
      this.msg.set('Saved');
    } catch (e) {
      this.msg.set((e as { error?: { message?: string } }).error?.message || 'Could not save');
    } finally {
      this.busy.set(false);
      this.saved.emit();
    }
  }

  async extra(date: string, type: '' | 'hourly' | 'double') {
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.setExtra(this.userId, date, type, type === 'hourly' ? this.hours! : undefined));
      this.msg.set('Saved');
    } catch (e) {
      this.msg.set((e as { error?: { message?: string } }).error?.message || 'Could not save');
    } finally {
      this.busy.set(false);
      this.saved.emit();
    }
  }
}
