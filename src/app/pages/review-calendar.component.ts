import { Component, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ApiService, AttendanceRecord, OffDecision, OffInfo } from '../core/api.service';
import { todayKey } from '../core/time-format';

type Mark = 'present' | 'absent' | 'leave' | 'unpaid';
const CYCLE: Mark[] = ['present', 'absent', 'leave', 'unpaid'];
const LABEL: Record<string, string> = { present: 'Present', late: 'Late', absent: 'Absent', leave: 'Paid leave', unpaid: 'Unpaid leave', off: 'Off', none: '–' };
const COLOR: Record<string, string> = { present: '#16a34a', late: '#ca8a04', absent: '#dc2626', leave: '#2563eb', unpaid: '#ea580c', off: '#6b7280', none: '#6b7280' };

import { AuthService } from '../core/auth.service';
import { PaySummaryComponent } from './pay-summary.component';

@Component({
    selector: 'app-review-calendar',
    imports: [FormsModule, PaySummaryComponent],
    styles: [`
    .grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; }
    .head { text-align: center; font-weight: 600; font-size: 12px; }
    .day { min-height: 62px; border: 1px solid #8884; border-radius: 8px; background: none; color: inherit; font: inherit; font-size: 12px; cursor: pointer; padding: 4px 2px; overflow-wrap: anywhere; }
    .day:disabled { cursor: default; opacity: .6; }
    .day b { display: block; }
    .day.changed { border: 2px dashed currentColor; }
    .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: end; margin-top: 12px; }
  `],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
    <section class="card">
      <h3>Calendar</h3>
      <p><b>Days off setting:</b> {{ setting() }}</p>
      <p class="muted">Click a date to change it: Present → Absent → Paid leave → Unpaid leave. Then press Save.</p>
      <div class="grid">
        @for (w of week; track w) { <div class="head">{{ w }}</div> }
        @for (b of blanks(); track $index) { <div></div> }
        @for (c of cells(); track c.date) {
          <button type="button" class="day" [class.changed]="!!changes[c.date]" [disabled]="c.locked || busy()" (click)="cycle(c)"
            [style.background-color]="c.unused ? '#db277733' : color[c.mark] + '22'">
            {{ c.label }}<b [style.color]="color[c.mark]">{{ c.half ? '½ ' : '' }}{{ c.offNote === 'Off used' && !changes[c.date] ? 'Off' : text[c.mark] }}@if (c.auto && !changes[c.date]) { · Auto }</b>{{ c.extra }} {{ c.offNote }}@if (c.hours) { <span style="display:block">{{ c.hours }}</span> }
          </button>
        }
      </div>
      <p>Total hours worked: <b>{{ totalHours() }}</b></p>
      <div class="row">
        <button class="btn primary" type="button" [disabled]="busy() || !count()" (click)="save()">Save {{ count() || '' }} change(s)</button>
        <button class="btn" type="button" [disabled]="busy() || !count()" (click)="changes = {}">Undo</button>
        <span>{{ msg() }}</span>
      </div>
    </section>

    <section class="card">
      <h3>Half day or clear a mark</h3>
      <div class="row">
        <label>Date <input type="date" [min]="from" [max]="to" [(ngModel)]="markDate" /></label>
        @if (halfOn()) {
          <button class="btn" type="button" [disabled]="busy() || !markDate" (click)="half('leave', 'annual')">Half-day paid leave</button>
          <button class="btn" type="button" [disabled]="busy() || !markDate" (click)="half('leave', 'unpaid')">Half-day unpaid leave</button>
          <button class="btn" type="button" [disabled]="busy() || !markDate" (click)="half('absent')">Half-day absent</button>
        }
        <button class="btn" type="button" [disabled]="busy() || !markDate" (click)="clear()">Clear mark</button>
      </div>
      <p>{{ msg() }}</p>
    </section>

    @if (auth.can('payroll_view')) {
      <app-pay-summary [userId]="userId" [from]="from" [to]="to" [version]="version" [itemsVersion]="itemsVersion" />
    }

    @if (auto(); as a) {
      <section class="card">
        <h3>Unused offs</h3>
        @if (!a.ended) {
          <p>Offs left: <b>{{ a.left }}</b>. Unused offs are picked (the last days worked) after the pay period ends.</p>
        } @else if (!a.pending.length) {
          <p class="muted">No unused offs in this period.</p>
        }
        @for (p of a.pending; track p.date) {
          <div class="row">
            <span>{{ p.date }}{{ p.units < 1 ? ' (½)' : '' }}: <b>{{ decisionText[p.decision] }}</b></span>
            @if (auth.can('attendance_edit')) {
              @if (!p.decision) {
                <button class="btn small primary" type="button" [disabled]="busy()" (click)="decide(p.date, 'ot')">Pay as OT</button>
                <button class="btn small" type="button" [disabled]="busy()" (click)="decide(p.date, 'carry')">Carry forward</button>
                <button class="btn small" type="button" [disabled]="busy()" (click)="decide(p.date, 'none')">No pay</button>
              } @else {
                <button class="btn small" type="button" [disabled]="busy()" (click)="decide(p.date, '')">Undo</button>
              }
            }
          </div>
        }
        <p>{{ msg() }}</p>
      </section>
    }

    @if (info().offType === 'monthly') {
      <section class="card">
        @if (auto(); as a) {
          <h3>Offs: {{ a.used }} of {{ a.allowance }} used @if (a.carried) { <small class="muted">({{ a.carried }} carried forward)</small> }</h3>
          <p class="muted">Absent days are counted as offs automatically. You can also pick a day in advance.</p>
        } @else {
          <h3>Days off: {{ offs().length }} of {{ info().monthlyOffs }} used</h3>
        }
        <div class="row">
          <label>Date <input type="date" [min]="from" [max]="to" [(ngModel)]="offDate" /></label>
          <button class="btn primary" type="button" [disabled]="busy() || !offDate" (click)="setOff(offDate, true)">Mark day off</button>
        </div>
        @for (d of offs(); track d) { <div class="row"><span>{{ d }}</span><button class="btn small" type="button" [disabled]="busy()" (click)="setOff(d, false)">Remove</button></div> }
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
  `
})
export class ReviewCalendarComponent implements OnChanges, OnInit {
  @Input() userId = '';
  @Input() person: unknown;
  @Input() version: unknown;
  @Input() itemsVersion = 0;
  auth = inject(AuthService);
  offDate = '';
  auto = signal<OffInfo | null>(null);
  decisionText: Record<OffDecision, string> = { '': 'Pending', ot: 'Paid as OT', carry: 'Carried forward', none: 'No pay' };
  private offRequest = 0;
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
    if (c['userId'] || c['from'] || c['to']) { this.markDate = ''; this.changes = {}; this.otDate = ''; this.msg.set(''); this.auto.set(null); }
    this.loadOffs();
  }

  private loadOffs() {
    const id = ++this.offRequest; // only the newest answer is shown
    if (!this.userId || !this.from || !this.to) return;
    this.api.offs(this.userId, this.from, this.to).subscribe({
      next: (a) => { if (id === this.offRequest) this.auto.set(a); },
      error: () => { if (id === this.offRequest) this.auto.set(null); },
    });
  }

  async decide(date: string, decision: OffDecision) {
    await this.run(() => firstValueFrom(this.api.offDecision(this.userId, date, decision)));
    this.loadOffs();
  }

  info() { return (this.person || {}) as { offType?: string; monthlyOffs?: number; offDates?: string[]; payType?: string }; }
  offs() { return (this.info().offDates || []).filter((d) => d >= this.from && d <= this.to); }

  async setOff(date: string, on: boolean) {
    await this.run(() => firstValueFrom(this.api.offDay({ userId: this.userId, date, on, from: this.from, to: this.to })));
    this.offDate = '';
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

  setting() {
    const p = this.info() as { offType?: string; monthlyOffs?: number; weeklyOffs?: number[]; weeklyOff?: number };
    if (p.offType === 'monthly') return `${p.monthlyOffs} off(s) a month: mark the dates below the calendar`;
    if (p.offType !== 'weekly') return 'Company setting';
    return `Weekly: ${(p.weeklyOffs?.length ? p.weeklyOffs : [p.weeklyOff ?? 0]).map((d) => this.week[(d + 6) % 7]).join(', ')}`;
  }

  markDate = '';
  halfOn = signal(false);
  ngOnInit() {
    this.api.settings().subscribe({ next: (s) => this.halfOn.set((s as { halfDayEnabled?: boolean }).halfDayEnabled !== false), error: () => {} });
  }
  half(status: 'leave' | 'absent', leaveType?: 'annual' | 'unpaid') {
    return this.run(() => firstValueFrom(this.api.manual({ userId: this.userId, date: this.markDate, status, halfDay: true, ...(leaveType ? { leaveType } : {}) })));
  }
  clear() { return this.run(() => firstValueFrom(this.api.clearMark(this.userId, this.markDate))); }

  blanks() { return this.from ? Array((new Date(`${this.from}T00:00:00Z`).getUTCDay() + 6) % 7) : []; }
  count() { return Object.keys(this.changes).length; }

  cells() {
    const list = [];
    const today = todayKey();
    for (let t = Date.parse(this.from); t <= Date.parse(this.to); t += 86400000) {
      const date = new Date(t).toISOString().slice(0, 10);
      const rec = this.records.find((r) => r.date === date && r.user?._id === this.userId);
      const x = rec as unknown as { status?: string; leaveType?: string; extraType?: string; extraHours?: number; sessions?: { out?: string | null; inMethod?: string; outMethod?: string }[]; workedMinutes?: number; checkIn?: string; checkOut?: string; shortFrom?: string } | undefined;
      const auto = !!x?.sessions?.some((s) => s.outMethod === 'auto' && s.inMethod !== 'auto');
      const off = this.isOff(date);
      const saved = !x ? (off ? 'off' : date < today ? 'absent' : 'none') : x.status === 'leave' && x.leaveType === 'unpaid' ? 'unpaid' : x.status || 'present';
      const units = this.auto()?.offs.find((o) => o.date === date)?.units;
      const unused = this.auto()?.pending.find((p) => p.date === date);
      const offNote = unused ? (unused.decision ? this.decisionText[unused.decision] : 'Unused off: pending') : units ? (units < 1 ? '½ off used' : 'Off used') : '';
      // older records have only check-in / check-out, without a list of sessions
      const minutes = x?.workedMinutes || (x?.checkIn && x.checkOut && !x.sessions?.length ? Math.round((Date.parse(x.checkOut) - Date.parse(x.checkIn)) / 60000) : 0);
      const open = x?.sessions?.length ? x.sessions.some((s) => !s.out) : !!x?.checkIn && !x.checkOut;
      // a worked day never shows an empty line: 0h 00m, or say that no times were saved
      const worked = x?.status === 'present' || x?.status === 'late' || !!x?.shortFrom;
      const none = !worked || open ? '' : x?.sessions?.length || x?.checkIn ? this.duration(0) : 'no times';
      list.push({
        minutes, hours: [minutes ? this.duration(minutes) : none, open ? 'not checked out' : ''].filter(Boolean).join(' + '),
        auto, offNote, unused: !!unused && !unused.decision, date, off, saved, worked: !!x?.sessions?.length && !['leave', 'absent'].includes(saved),
        mark: this.changes[date] || saved, half: (rec as unknown as { halfDay?: boolean } | undefined)?.halfDay,
        label: new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
        extra: x?.extraType === 'double' ? 'Double duty' : x?.extraType === 'hourly' ? `OT ${x.extraHours} h` : off && x?.sessions?.length ? 'Off-day work' : '',
        // future days, and off days already worked (approved on Payroll), are not changed here
        locked: date > today || (off && !!x),
      });
    }
    return list;
  }

  private duration(minutes: number) { return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`; }
  totalHours() { return this.duration(this.cells().reduce((t, c) => t + c.minutes, 0)); }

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
