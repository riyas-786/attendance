import { Component, OnInit, ViewChild, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { DayViewComponent } from './day-view.component';
import { ReviewCalendarComponent } from './review-calendar.component';
import { AdjustmentsComponent } from './adjustments.component';
import { ApiService, AttendanceRecord, StaffMember, Shift } from '../core/api.service';
import { TimeFormat, formatClock, todayKey, zonedTimeToIso } from '../core/time-format';

interface SessionEdit { in: string; out: string; origIn?: string; origOut?: string; kind: string; }
interface Row { rec: AttendanceRecord; sessions: SessionEdit[]; status: string; extra: string; hours: number | null; changed: boolean; error: string; }

import { PeriodSelectComponent } from './period-select.component';

@Component({
    selector: 'app-month-review',
    imports: [FormsModule, AdjustmentsComponent, PeriodSelectComponent, ReviewCalendarComponent, DayViewComponent],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
    <section class="pay-page">
      <header class="pay-head"><div class="pay-title"><h2>Payroll</h2>
        <p class="pay-sub">Check every entry before payroll. Change what is wrong, then press Save on that row.</p></div></header>

      <section class="card pay-filters"><div class="filters manual">
        <app-period-select [from]="from" [to]="to" (pick)="from = $event.from; to = $event.to; adjMonth = $event.key; load()" />
        <label>Status
          <select [(ngModel)]="statusFilter">
            <option value="">All statuses</option>
            <option value="present">Present</option>
            <option value="late">Late</option>
            <option value="absent">Absent</option>
            <option value="leave">Paid leave</option>
            <option value="unpaid">Unpaid leave</option>
          </select>
        </label>
        <label>From <input type="date" [(ngModel)]="from" (change)="load()" /></label>
        <label>To <input type="date" [(ngModel)]="to" (change)="load()" /></label>
        <select [(ngModel)]="userId" (change)="load()" aria-label="Staff">
          <option value="">All staff</option>
          @for (u of staff(); track u._id) { <option [value]="u._id">{{ u.name }}</option> }
        </select>
      </div>
      @if (auth.can('attendance_edit')) {
        <div style="display:flex;gap:6px;margin-top:8px">
          <button class="btn small" type="button" [class.primary]="view === 'calendar'" (click)="view = 'calendar'">Calendar</button>
          <button class="btn small" type="button" [class.primary]="view === 'list'" (click)="view = 'list'">List</button>
          <button class="btn small" type="button" [class.primary]="view === 'day'" (click)="view = 'day'">Day</button>
        </div>
      }
      @if (auth.can('attendance_edit') && view === 'list') {
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">
          @for (f of filters; track f.key) {
            <button class="btn small" type="button" [class.primary]="filter === f.key" (click)="filter = f.key">{{ f.label }} ({{ count(f.key) }})</button>
          }
        </div>
      }
      </section>
      @if (auth.can('attendance_view', 'attendance_edit') && (view === 'day' || !auth.can('attendance_edit'))) { <app-day-view [staff]="staff()" /> }
      @if (auth.can('attendance_edit') && view !== 'day') {
      @if (msg()) { <p class="muted">{{ msg() }}</p> }

      @if (autoStaff().length) {
        <section class="card">
          <h3>Auto check-outs: salary pending until approved</h3>
          <label style="display:flex;flex-direction:row;gap:8px;align-items:center"><input type="checkbox" style="width:auto" [checked]="allApproved()" [disabled]="busy()" (change)="approve($any($event.target))" /> <b>Approve all staff</b></label>
          @for (p of autoStaff(); track p.userId) {
            <label style="display:flex;flex-direction:row;gap:8px;align-items:center"><input type="checkbox" style="width:auto" [checked]="!p.pending" [disabled]="busy()" (change)="approve($any($event.target), p.userId)" />
              {{ p.name }}: {{ p.days }} auto check-out day(s) <span class="badge" [class.late]="p.pending">{{ p.pending ? 'Pending' : 'Approved' }}</span></label>
          }
        </section>
      }

      @if (view === 'calendar') {
        @if (userId) {
          <app-review-calendar [userId]="userId" [from]="from" [to]="to" [records]="records()" [isOff]="offDay" [start]="startFor()" [hoursPerDay]="hoursFor()" (saved)="load(); reloadStaff()" [person]="person()" [version]="rows()" [itemsVersion]="itemsVersion" />
        } @else { <section class="card">Choose one employee above to see the calendar.</section> }
      } @else {
      @if (gaps().length) {
        <div class="table-wrap card"><table class="plain">
          <thead><tr><th>Day with no check-in</th><th>Staff</th><th>Type</th><th></th></tr></thead>
          <tbody>
            @for (x of gaps(); track x.userId + x.date) {
              <tr><td>{{ day(x.date) }}</td><td><b>{{ x.name }}</b></td>
                <td>
                  <select [(ngModel)]="pick[x.userId + x.date]" aria-label="Mark this day">
                    <option [ngValue]="undefined">{{ x.off ? 'Weekly off / holiday' : 'Absent' }}</option>
                    <option value="present">Present</option><option value="late">Late</option>
                    <option value="leave">Paid leave</option><option value="unpaid">Unpaid leave</option>
                    @if (!x.off) { <option value="hourly">Present + overtime</option><option value="double">Double duty</option> }
                  </select>
                  @if (pick[x.userId + x.date] === 'hourly') { <input type="number" min="0.5" max="16" step="0.5" placeholder="OT hours" [(ngModel)]="otHours[x.userId + x.date]" /> }
                  @if (pick[x.userId + x.date]) { <button class="btn small primary" type="button" [disabled]="busy() || (pick[x.userId + x.date] === 'hourly' && !otHours[x.userId + x.date])" (click)="mark(x)">Save</button> }
                </td>
                <td><button class="btn small" type="button" (click)="fill(x, addBox)">Add times</button>
                  @if (auth.can('payroll_edit')) { <button class="btn small" type="button" (click)="earnings(x.userId, x.date)">Add / edit</button> }</td></tr>
            }
          </tbody>
        </table></div>
      }

      <div class="table-wrap card">
      <table class="plain" style="min-width:900px">
        <thead><tr><th>Date / staff</th><th>Check in – check out</th><th>Status</th><th>Extra pay</th><th></th></tr></thead>
        <tbody>
          @for (row of visible(); track row.rec._id) {
            <tr>
              <td><b>{{ row.rec.user?.name }}</b><div class="muted">{{ day(row.rec.date) }}</div></td>
              <td>
                @for (s of row.sessions; track $index) {
                  <div style="display:flex;gap:6px;align-items:center;margin-bottom:4px">
                    <input type="time" [(ngModel)]="s.in" (ngModelChange)="row.changed = true" aria-label="Check in" />
                    <input type="time" [(ngModel)]="s.out" (ngModelChange)="row.changed = true" aria-label="Check out" />
                    <span class="badge" [class.late]="s.kind === 'Auto' || s.kind === 'No check-out'">{{ s.kind }}</span>
                    <button class="btn small" type="button" (click)="removeSession(row, $index)" title="Delete this check-in">✕</button>
                  </div>
                }
                <button class="btn small" type="button" (click)="addSession(row)">+ Add check-in</button>
              </td>
              <td>
                <select [(ngModel)]="row.status" (ngModelChange)="row.changed = true" aria-label="Status">
                  <option value="present">Present</option><option value="late">Late</option>
                  <option value="leave">Paid leave</option><option value="unpaid">Unpaid leave</option><option value="absent">Absent</option>
                </select>
              </td>
              <td>
                @if (isOff(row.rec.date, $safeNavigationMigration(row.rec.user?._id))) {
                  <span class="muted">Weekend / holiday: decide on Payroll Report</span>
                } @else {
                  <select [(ngModel)]="row.extra" (ngModelChange)="row.changed = true" aria-label="Extra pay">
                    <option value="">None</option><option value="double">Double duty</option><option value="hourly">Overtime hours</option>
                  </select>
                  @if (row.extra === 'hourly') { <input class="pct" type="number" min="0.5" max="16" step="0.5" [(ngModel)]="row.hours" (ngModelChange)="row.changed = true" aria-label="Overtime hours" /> }
                }
              </td>
              <td>
                <button class="btn small primary" type="button" [disabled]="!row.changed || busy()" (click)="save(row)">Save</button>
                @if (auth.can('payroll_edit') && row.rec.user) { <button class="btn small" type="button" title="Extra earnings and deductions" (click)="earnings(row.rec.user._id, row.rec.date)">Add / edit</button> }
                @if (row.error) { <div class="muted" style="color: var(--warn)">{{ row.error }}</div> }
              </td>
            </tr>
          } @empty { <tr><td colspan="5" class="muted">{{ gaps().length ? 'No saved entries. See the days listed above.' : 'No entries' }}</td></tr> }
        </tbody>
      </table>
      </div>

      <section class="card pay-filters" #addBox>
        <h3>Add a missing day</h3>
        <div class="filters manual">
          <select [(ngModel)]="add.userId" aria-label="Staff"><option value="">Select staff…</option>
            @for (u of staff(); track u._id) { <option [value]="u._id">{{ u.name }}</option> }
          </select>
          <input type="date" [(ngModel)]="add.date" aria-label="Date" />
          <label>In <input type="time" [(ngModel)]="add.in" /></label>
          <label>Out <input type="time" [(ngModel)]="add.out" /></label>
          <button class="btn primary" type="button" [disabled]="!add.userId || !add.date || !add.in || !add.out || busy()" (click)="addDay()">Add</button>
        </div>
      </section>
      }
      }
      @if (auth.can('payroll_edit')) { <app-adjustments [userId]="userId" [(month)]="adjMonth" (changed)="itemsVersion = itemsVersion + 1" /> }
    </section>
  `
})
export class MonthReviewComponent implements OnInit {
  private api = inject(ApiService);
  private tf = inject(TimeFormat);
  from = todayKey().slice(0, 8) + '01';
  to = todayKey();
  userId = '';
  auth = inject(AuthService);
  filter = 'all';
  adjMonth = '';
  itemsVersion = 0;
  pick: Record<string, string | undefined> = {};
  otHours: Record<string, number> = {};
  private dutyStart = '09:00';
  dutyHours = 8;
  view: 'calendar' | 'list' | 'day' = 'calendar';
  // monthly-salary staff with offs per month: only holidays are fixed days off, the rest is picked from attendance
  offDay = (date: string) => {
    const u = this.staff().find((x) => x._id === this.userId) as { offType?: string; payType?: string } | undefined;
    return u?.offType === 'monthly' && u.payType !== 'daily' && u.payType !== 'hourly' ? this.off.holidays.includes(date) : this.isOff(date, this.userId);
  };
  person() { return this.staff().find((u) => u._id === this.userId); }
  reloadStaff() { this.api.staff().subscribe((s) => this.staff.set(s.filter((u) => u.role === 'staff' && u.active))); }
  records() { return this.rows().map((r) => r.rec); }
  // the staff list holds only the duty's id: look the duty up
  duties = signal<Shift[]>([]);
  private dutyOf(userId: string) {
    const id = this.staff().find((u) => u._id === userId)?.shift;
    return this.duties().find((d) => d._id === id);
  }
  hoursFor() { return this.dutyOf(this.userId)?.hours || this.dutyHours; }
  startFor() { return this.dutyOf(this.userId)?.workStart || this.dutyStart; }
  @ViewChild(AdjustmentsComponent) adjustments?: AdjustmentsComponent;
  private startDay = 1;
  statusFilter = '';
  filters = [
    { key: 'all', label: 'All' }, { key: 'check', label: 'To check' }, { key: 'auto', label: 'Auto check-out' },
    { key: 'missed', label: 'Missed check-in' }, { key: 'noout', label: 'Missed check-out' },
    { key: 'ot', label: 'Overtime' }, { key: 'double', label: 'Double duty' }, { key: 'offday', label: 'Weekend / holiday duty' },
  ];
  private loaded = signal(false);
  rows = signal<Row[]>([]);
  staff = signal<StaffMember[]>([]);
  msg = signal('');
  busy = signal(false);
  add = { userId: '', date: '', in: '', out: '' };
  private off: { weekendDays: number[]; holidays: string[] } = { weekendDays: [], holidays: [] };

  ngOnInit() {
    this.api.settings().subscribe({ next: (s) => { this.off = { weekendDays: s.weekendDays || [], holidays: s.holidays || [] }; const c = s as { workStart?: string; payHoursPerDay?: number }; this.dutyStart = c.workStart || '09:00'; this.dutyHours = Number(c.payHoursPerDay) || 8; }, error: () => {} });
    this.api.staff().subscribe((s) => this.staff.set(s.filter((u) => u.role === 'staff' && u.active)));
    this.api.shifts().subscribe({ next: (d) => this.duties.set(d), error: () => {} });
    this.api.payPeriod().subscribe({
      next: (p) => { this.startDay = Number(p.current.from.slice(8)); this.from = p.current.from; this.to = p.current.to; this.load(); },
      error: () => this.load(),
    });
  }

  isOff(date: string, userId = ''): boolean {
    const u = this.staff().find((x) => x._id === userId) as { offType?: string; weeklyOff?: number; weeklyOffs?: number[]; offDates?: string[] } | undefined;
    if (u?.offType === 'weekly') return (u.weeklyOffs?.length ? u.weeklyOffs : [u.weeklyOff]).includes(new Date(`${date}T00:00:00Z`).getUTCDay()) || this.off.holidays.includes(date);
    if (u?.offType === 'monthly') return !!u.offDates?.includes(date) || this.off.holidays.includes(date); return this.off.weekendDays.includes(new Date(`${date}T00:00:00Z`).getUTCDay()) || this.off.holidays.includes(date); }
  day(date: string) { return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }); }

  visible() { return this.rows().filter((r) => r.changed || (this.matches(r, this.filter) && this.hasStatus(r))); }

  // uses the saved status, so a row does not disappear while it is being edited
  private hasStatus(r: Row) { return !this.statusFilter || this.toRow(r.rec).status === this.statusFilter; }

  count(key: string) {
    return this.rows().filter((r) => this.matches(r, key) && this.hasStatus(r)).length + (key === 'missed' ? this.missed().length : key === 'all' ? this.missed().length + this.daysOff().length : 0);
  }

  private matches(r: Row, key: string) {
    const has = (kind: string) => r.sessions.some((s) => s.kind === kind);
    const ot = r.rec.extraType === 'hourly' || (r.rec as { otStatus?: string }).otStatus === 'accepted';
    switch (key) {
      case 'check': return !!r.extra || has('Auto') || has('No check-out');
      case 'auto': return has('Auto');
      case 'missed': return r.status === 'absent' && !r.sessions.length;
      case 'noout': return has('No check-out');
      case 'ot': return ot;
      case 'double': return r.rec.extraType === 'double';
      case 'offday': return this.isOff(r.rec.date) && !!r.sessions.length;
      default: return true;
    }
  }

  // past working days for which an active staff member has no entry at all
  missed() { return this.noEntry(false); }

  // weekly offs and holidays nobody checked in on: shown so that no date looks skipped
  daysOff() { return this.statusFilter ? [] : this.noEntry(true); }

  gaps() {
    if (this.filter === 'missed') return this.missed();
    if (this.filter !== 'all') return [];
    return [...this.missed(), ...this.daysOff()].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  }

  private noEntry(off: boolean) {
    const list: { userId: string; name: string; date: string; off: boolean }[] = [];
    // days with no entry have no status; they are shown for "All statuses" or "Absent"
    if (!this.loaded() || (!off && this.statusFilter && this.statusFilter !== 'absent')) return list;
    const have = new Set(this.rows().map((r) => `${r.rec.user?._id}|${r.rec.date}`));
    const people = this.staff().filter((u) => u.active && (!this.userId || u._id === this.userId));
    const today = todayKey();
    for (let t = Date.parse(this.from); t <= Date.parse(this.to); t += 86400000) {
      const date = new Date(t).toISOString().slice(0, 10);
      if (date >= today) continue;
      for (const u of people) {
        if (this.isOff(date, u._id) !== off) continue;
        if ((!u.joinDate || date >= u.joinDate) && !have.has(`${u._id}|${date}`)) list.push({ userId: u._id, name: u.name, date, off });
      }
    }
    return list;
  }

  // a pay month is named by the month it ends in
  earnings(userId: string, date: string) {
    const [y, m, d] = date.split('-').map(Number);
    const month = new Date(Date.UTC(y, m - 1 + (this.startDay > 1 && d >= this.startDay ? 1 : 0), 1)).toISOString().slice(0, 7);
    this.adjustments?.openFor(userId, date, month);
  }

  // saves an absent day as the chosen type; worked days get the normal duty times, which can be edited afterwards
  async mark(x: { userId: string; date: string }) {
    const key = x.userId + x.date;
    const type = this.pick[key]!;
    const worked = !['leave', 'unpaid'].includes(type);
    const shift = this.dutyOf(x.userId);
    const [y, m, d] = x.date.split('-').map(Number);
    const [h, min] = (shift?.workStart || this.dutyStart).split(':').map(Number);
    const at = (hours: number) => new Date(new Date(y, m - 1, d, h, min).getTime() + hours * 3600000).toISOString();
    const sessions = [{ in: at(0), out: at(shift?.hours || this.dutyHours) }];
    if (type === 'double') sessions.push({ in: at(shift?.hours || this.dutyHours), out: at((shift?.hours || this.dutyHours) * 2) });
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.manual({
        userId: x.userId,
        date: x.date,
        status: type === 'late' ? 'late' : worked ? 'present' : 'leave',
        ...(worked ? { sessions } : { leaveType: type === 'unpaid' ? 'unpaid' as const : 'annual' as const }),
      }));
      if (type === 'hourly' || type === 'double') {
        await firstValueFrom(this.api.setExtra(x.userId, x.date, type, type === 'hourly' ? this.otHours[key] : undefined));
      }
      this.msg.set(`Saved: ${this.day(x.date)}`);
      delete this.pick[key];
    } catch (e) {
      this.msg.set((e as { error?: { message?: string } }).error?.message || 'Could not save');
    } finally {
      this.busy.set(false);
      this.load();
    }
  }

  // staff with automatic check-outs in the dates shown
  autoStaff() {
    const list = new Map<string, { userId: string; name: string; days: number; pending: number }>();
    for (const r of this.rows()) {
      const rec = r.rec as unknown as { autoApproved?: boolean; sessions?: { inMethod?: string; outMethod?: string }[] };
      const u = r.rec.user;
      if (!u || !rec.sessions?.some((s) => s.outMethod === 'auto' && s.inMethod !== 'auto')) continue;
      const p = list.get(u._id) || { userId: u._id, name: u.name, days: 0, pending: 0 };
      p.days++;
      if (!rec.autoApproved) p.pending++;
      list.set(u._id, p);
    }
    return [...list.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  allApproved() { return this.autoStaff().every((p) => !p.pending); }

  async approve(box: HTMLInputElement, userId = this.userId) {
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.approveAuto({ from: this.from, to: this.to, ...(userId ? { userId } : {}), approved: box.checked }));
      this.msg.set(box.checked ? 'Approved' : 'Approval removed: salary is pending');
    } catch (e) {
      box.checked = !box.checked;
      this.msg.set((e as { error?: { message?: string } }).error?.message || 'Could not save the approval');
    } finally {
      this.busy.set(false);
      this.load();
    }
  }

  fill(x: { userId: string; date: string }, box: HTMLElement) {
    this.add = { userId: x.userId, date: x.date, in: '', out: '' };
    box.scrollIntoView({ behavior: 'smooth' });
  }

  private clock(iso: string) { return formatClock(iso, false, true, this.tf.tz()); }

  private toRow(rec: AttendanceRecord): Row {
    return {
      rec,
      sessions: (rec.sessions ?? []).map((s) => ({
        in: this.clock(s.in), out: s.out ? this.clock(s.out) : '', origIn: s.in, origOut: s.out || undefined,
        kind: !s.out ? 'No check-out' : s.outMethod === 'auto' ? 'Auto' : s.outMethod === 'admin' ? 'Admin' : 'Manual',
      })),
      status: rec.status === 'leave' && (rec as { leaveType?: string }).leaveType === 'unpaid' ? 'unpaid' : rec.status,
      extra: rec.extraType === 'double' || rec.extraType === 'hourly' ? rec.extraType : '',
      hours: rec.extraHours || null,
      changed: false,
      error: '',
    };
  }

  // keep = rows with unsaved changes survive a reload after saving another row
  load(savedId?: string) {
    if (!this.from || !this.to || !this.auth.can('attendance_edit')) return;
    if (!savedId) this.loaded.set(false);
    const unsaved = new Map(savedId ? this.rows().filter((r) => r.changed && r.rec._id !== savedId).map((r) => [r.rec._id, r]) : []);
    this.api.allAttendance({ from: this.from, to: this.to, userId: this.userId || undefined }).subscribe({
      next: (list) => {
        this.rows.set([...list].sort((a, b) => a.date.localeCompare(b.date) || (a.user?.name || '').localeCompare(b.user?.name || '')).map((r) => unsaved.get(r._id) ?? this.toRow(r)));
        this.loaded.set(true);
      },
      error: (e) => this.msg.set(e.error?.message || 'Could not load the entries'),
    });
  }

  addSession(row: Row) { row.sessions.push({ in: '', out: '', kind: 'New' }); row.changed = true; }
  removeSession(row: Row, i: number) {
    if (!confirm('Delete this check-in and check-out?')) return;
    row.sessions.splice(i, 1);
    row.changed = true;
  }

  // Unchanged times are sent back exactly as they were; an earlier time than the one before means the next day
  private buildSessions(date: string, list: SessionEdit[]) {
    let previous = 0;
    const moment = (value: string, orig?: string) => {
      if (orig && this.clock(orig) === value) { previous = new Date(orig).getTime(); return orig; }
      const origDay = orig ? new Date(orig).toLocaleDateString('en-CA', this.tf.tz() ? { timeZone: this.tf.tz() } : {}) : date;
      let iso = zonedTimeToIso(origDay, value, this.tf.tz());
      if (new Date(iso).getTime() < previous) iso = new Date(new Date(iso).getTime() + 24 * 3600 * 1000).toISOString();
      previous = new Date(iso).getTime();
      return iso;
    };
    return list.map((s) => ({ in: moment(s.in, s.origIn), out: s.out ? moment(s.out, s.origOut) : null }));
  }

  async save(row: Row) {
    const userId = row.rec.user?._id;
    if (!userId) return;
    row.error = '';
    if (row.sessions.some((s) => !s.in)) { row.error = 'Enter every check-in time'; return; }
    if (row.extra === 'hourly' && !row.hours) { row.error = 'Enter the overtime hours'; return; }
    const before = this.toRow(row.rec);
    this.busy.set(true);
    try {
      const timesChanged = JSON.stringify(row.sessions.map((s) => [s.in, s.out])) !== JSON.stringify(before.sessions.map((s) => [s.in, s.out]));
      const statusChanged = row.status !== before.status;
      if (timesChanged || statusChanged) {
        await firstValueFrom(this.api.manual({
          userId,
          date: row.rec.date,
          ...(timesChanged ? { sessions: this.buildSessions(row.rec.date, row.sessions) } : {}),
          ...(statusChanged ? { status: row.status === 'unpaid' ? 'leave' : row.status, halfDay: false } : {}),
          ...(statusChanged && (row.status === 'leave' || row.status === 'unpaid') ? { leaveType: row.status === 'unpaid' ? 'unpaid' as const : 'annual' as const } : {}),
        }));
      }
      if (row.extra !== before.extra || (row.extra === 'hourly' && row.hours !== before.hours)) {
        await firstValueFrom(this.api.setExtra(userId, row.rec.date, row.extra as '' | 'hourly' | 'double', row.hours ?? undefined));
      }
      this.msg.set(`Saved: ${row.rec.user?.name}, ${this.day(row.rec.date)}`);
      this.load(row.rec._id);
    } catch (e) {
      row.error = (e as { error?: { message?: string } }).error?.message || 'Could not save';
    } finally {
      this.busy.set(false);
    }
  }

  async addDay() {
    const { userId, date } = this.add;
    this.busy.set(true);
    try {
      const existing = await firstValueFrom(this.api.allAttendance({ date, userId }));
      if (existing.length) { this.msg.set('That day already has an entry: change it in the list above.'); return; }
      const sessions = this.buildSessions(date, [{ in: this.add.in, out: this.add.out, kind: 'New' }]);
      await firstValueFrom(this.api.manual({ userId, date, status: 'present', sessions }));
      this.msg.set('Day added');
      this.add = { userId: '', date: '', in: '', out: '' };
      this.load();
    } catch (e) {
      this.msg.set((e as { error?: { message?: string } }).error?.message || 'Could not add the day');
    } finally {
      this.busy.set(false);
    }
  }
}
