import { Component, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { todayDate } from '../core/time-format';
import { FormsModule } from '@angular/forms';
import { initials } from '../core/initials';
import { AuthService } from '../core/auth.service';
import { ApiService, NO_COMPANY, PayPeriodInfo, ReportFilters, ReportPreview, Shift, StaffMember, WorkLocation, PayrollQuery } from '../core/api.service';

const pad = (n: number) => String(n).padStart(2, '0');
const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const STATUSES = [
  { key: 'present', label: 'Present' },
  { key: 'late', label: 'Late' },
  { key: 'leave', label: 'On leave' },
  { key: 'absent', label: 'Absent' },
];

import { PeriodSelectComponent } from './period-select.component';

import { ReportPayComponent } from './report-pay.component';

@Component({
    selector: 'app-reports',
    imports: [FormsModule, PeriodSelectComponent, ReportPayComponent],
    styles: [`.filtered { background: var(--warn-soft); color: var(--warn); border-radius: 99px; padding: 3px 12px; font-size: 13px; font-weight: 600; }`],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
    <section class="pay-page">
      <header class="pay-head">
        <div class="pay-title">
          <h2>Attendance reports</h2>
          <p class="pay-sub">Choose what to include, check the preview, then download. The filters apply to the preview, the Excel file and the CSV.</p>
        </div>
        <div class="pay-downloads">
          <button class="btn primary" [disabled]="busy()" (click)="download('xlsx')">Download Excel</button>
          <button class="btn" [disabled]="busy()" (click)="download('csv')">CSV</button>
        </div>
      </header>

      <div class="card pay-filters">
        <div class="group">
          <p class="group-title">Dates</p>
          <div class="filters">
            <app-period-select [from]="from" [to]="to" [untilToday]="true" (pick)="from = $event.from; to = $event.to; preview()" />
            <label>From <input type="date" [(ngModel)]="from" /></label>
            <label>To <input type="date" [(ngModel)]="to" /></label>
            <button class="btn small" (click)="range('today')">Today</button>
            <button class="btn small" (click)="range('week')">Last 7 days</button>
            <button class="btn small" (click)="range('month')">{{ pp()?.custom ? 'This pay period' : 'This month' }}</button>
            <button class="btn small" (click)="range('last')">{{ pp()?.custom ? 'Last pay period' : 'Last month' }}</button>
          </div>
        </div>

        <div class="group">
          <p class="group-title">Who</p>
          <div class="filters">
            <label>Employee
              <select [(ngModel)]="userId">
                <option value="">All employees</option>
                @for (u of staff(); track u._id) { <option [value]="u._id">{{ u.name }}{{ u.employeeId ? ' (' + u.employeeId + ')' : '' }}{{ u.active ? '' : ' – inactive' }}</option> }
              </select>
            </label>
            <label>Company
              <select [(ngModel)]="company">
                <option value="">All companies</option>
                @for (c of companies(); track c) { <option [value]="c">{{ c }}</option> }
                <option [value]="noCompany">No company set</option>
              </select>
            </label>
            <label>Department
              <select [(ngModel)]="department">
                <option value="">All departments</option>
                @for (d of departments(); track d) { <option [value]="d">{{ d }}</option> }
              </select>
            </label>
            <label>Duty
              <select [(ngModel)]="shift">
                <option value="">All duties</option>
                @for (s of shifts(); track s._id) { <option [value]="s._id">{{ s.name }} ({{ s.workStart }})</option> }
              </select>
            </label>
            @if (seesPay) {
              <label>Pay type
                <select [(ngModel)]="payType">
                  <option value="">All</option>
                  <option value="monthly">Monthly salary</option>
                  <option value="daily">Per day</option>
                  <option value="hourly">Per hour</option>
                </select>
              </label>
            }
            <label>Balance paid by
              <select [(ngModel)]="salaryMode">
                <option value="">Cash and bank</option>
                <option value="cash">Cash</option>
                <option value="bank">Bank</option>
              </select>
            </label>
            <label>Check-out type
              <select [(ngModel)]="checkout">
                <option value="">All check-outs</option>
                <option value="auto">Auto check-out only</option>
              </select>
            </label>
            <label>Check-in place
              <select [(ngModel)]="place">
                <option value="">Any place</option>
                @for (l of places(); track l._id) { <option [value]="l.name">{{ l.name }}</option> }
                <option value="__none__">Not at a saved place</option>
              </select>
            </label>
          </div>
        </div>

        <div class="group">
          <p class="group-title">Status</p>
          <div class="filters" style="margin:0">
            @for (s of statusList; track s.key) {
              <label class="pill-check"><input type="checkbox" [checked]="status().includes(s.key)" (change)="toggleStatus(s.key)" /> {{ s.label }}</label>
            }
            <label class="pill-check" title="Lists working days where a person has no record at all as absent (active staff, up to yesterday; weekends and holidays from Settings are skipped)">
              <input type="checkbox" [(ngModel)]="includeAbsent" /> Include days with no record as absent
            </label>
          </div>
        </div>

        <div class="actions left" style="margin-top:18px">
          <button class="btn primary" [disabled]="busy()" (click)="preview()">Show preview</button>
          <button class="btn" (click)="reset()">Reset filters</button>
        </div>
        @if (msg()) { <div class="error">{{ msg() }}</div> }
      </div>

      @if (data(); as d) {
        <div class="pay-meta">
          <span class="period-pill">{{ d.from }} to {{ d.to }}</span>
          <span class="muted">{{ d.total }} record{{ d.total === 1 ? '' : 's' }}{{ d.filters?.length ? ' (filtered)' : '' }}</span>
        </div>
        @if (d.filters?.length) {
          <div class="pay-meta"><span class="filtered">Filtered: {{ d.filters!.join(' · ') }}</span></div>
        }
        <div class="pay-stats">
          <div class="pstat"><span>Present</span><b class="pos">{{ d.counts.present }}</b></div>
          <div class="pstat"><span>Late</span><b style="color: var(--warn)">{{ d.counts.late }}</b></div>
          <div class="pstat"><span>On leave</span><b style="color: var(--info)">{{ d.counts.leave }}</b></div>
          <div class="pstat"><span>Absent</span><b class="neg">{{ d.counts.absent }}</b></div>
          <div class="pstat net"><span>Hours worked</span><b>{{ d.hours }}</b></div>
        </div>
        @if (seesSalary) { <app-report-pay [query]="payQuery()" /> }
        @if (d.total > d.rows.length) { <p class="muted" style="margin:0">Showing the first {{ d.rows.length }} rows. The downloads contain all {{ d.total }}.</p> }
        <div class="table-wrap card">
          <table class="plain">
            <thead><tr>@for (c of cols(); track c) { <th>{{ c }}</th> }</tr></thead>
            <tbody>
              @for (r of d.rows; track $index) {
                <tr>
                  <td style="white-space:nowrap">{{ r[0] }}</td>
                  <td>
                    <div class="emp">
                      <span class="avatar" aria-hidden="true">{{ ini(r[2]) }}</span>
                      <div class="emp-text"><b>{{ r[2] }}</b><span class="muted">{{ r[1] }}{{ r[3] ? ' · ' + r[3] : '' }}</span></div>
                    </div>
                  </td>
                  <td>{{ r[7] || '—' }}</td>
                  <td>{{ r[6] || '—' }}</td>
                  <td>{{ r[8] || '—' }}</td>
                  <td><span class="badge" [class]="r[9]">{{ r[9] }}</span></td>
                </tr>
              } @empty {
                <tr><td colspan="6" class="muted">Nothing matches these filters</td></tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `
})
export class ReportsComponent implements OnInit {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  /** pay type is a salary field: only shown to people allowed to see pay (the server checks this too) */
  readonly seesPay = this.auth.can('payroll_view', 'payroll_edit', 'salary_summary');
  readonly noCompany = NO_COMPANY;
  readonly seesSalary = this.auth.can('payroll_view');
  payQuery = signal<PayrollQuery & { salaryMode?: string }>({}); // the filters of the preview on screen
  busy = signal(false);
  msg = signal('');
  data = signal<ReportPreview | null>(null);
  staff = signal<StaffMember[]>([]);
  shifts = signal<Shift[]>([]);
  places = signal<WorkLocation[]>([]);
  status = signal<string[]>([]);
  statusList = STATUSES;

  from = '';
  to = '';
  userId = '';
  department = '';
  shift = '';
  place = '';
  checkout: '' | 'auto' = '';
  company = '';
  payType = '';
  salaryMode = '';
  includeAbsent = false;

  companies = computed(() => [...new Set(this.staff().map((u) => (u.company || '').trim()).filter(Boolean))].sort());
  departments = computed(() => [...new Set(this.staff().map((u) => u.department).filter((d): d is string => !!d))].sort());
  cols = () => ['Date', 'Employee', 'Sessions', 'Hours', 'Places', 'Status'];

  pp = signal<PayPeriodInfo | null>(null);
  ini = initials;
  constructor() { this.range('month'); }

  ngOnInit() {
    this.api.payPeriod().subscribe({
      next: (p) => { this.pp.set(p); this.range('month'); this.preview(); }, // the dates follow the pay period set in Settings
      error: () => {},
    });
    this.api.staff().subscribe((s) => this.staff.set(s.filter((u) => u.role === 'staff' && u.active)));
    this.api.shifts().subscribe((s) => this.shifts.set(s));
    this.api.locations().subscribe((l) => this.places.set(l));
    this.preview();
  }

  range(kind: 'today' | 'week' | 'month' | 'last') {
    const n = todayDate();
    if (kind === 'today') { this.from = this.to = fmt(n); }
    else if (kind === 'week') { this.from = fmt(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 6)); this.to = fmt(n); }
    else if (kind === 'month' && this.pp()) { this.from = this.pp()!.current.from; this.to = fmt(n); }
    else if (kind === 'last' && this.pp()) { this.from = this.pp()!.previous.from; this.to = this.pp()!.previous.to; }
    else if (kind === 'month') { this.from = fmt(new Date(n.getFullYear(), n.getMonth(), 1)); this.to = fmt(n); }
    else { this.from = fmt(new Date(n.getFullYear(), n.getMonth() - 1, 1)); this.to = fmt(new Date(n.getFullYear(), n.getMonth(), 0)); }
  }

  toggleStatus(key: string) {
    this.status.update((l) => (l.includes(key) ? l.filter((k) => k !== key) : [...l, key]));
  }

  reset() {
    this.range('month');
    this.userId = this.department = this.shift = this.place = this.company = this.payType = this.salaryMode = '';
    this.includeAbsent = false;
    this.checkout = '';
    this.status.set([]);
    this.preview();
  }

  private filters(): ReportFilters {
    return {
      from: this.from, to: this.to,
      userId: this.userId, department: this.department, shift: this.shift, place: this.place, checkout: this.checkout,
      company: this.company, payType: this.seesPay ? this.payType : '', salaryMode: this.salaryMode,
      status: this.status().join(','),
      includeAbsent: this.includeAbsent ? 'true' : '',
    };
  }

  /** any "who" or status filter beyond the dates */
  hasFilters() {
    return !!(this.userId || this.company || this.department || this.shift || this.payType || this.salaryMode || this.place || this.checkout || this.status().length || this.includeAbsent);
  }

  private valid() {
    if (!this.from || !this.to) { this.msg.set('Choose the From and To dates'); return false; }
    if (this.from > this.to) { this.msg.set('The From date must be on or before the To date'); return false; }
    this.msg.set('');
    return true;
  }

  preview() {
    if (!this.valid()) return;
    this.busy.set(true);
    const f = this.filters();
    this.payQuery.set({ from: f.from, to: f.to, userId: f.userId, department: f.department, shift: f.shift, company: f.company, payType: f.payType, salaryMode: f.salaryMode });
    this.api.reportPreview(this.filters()).subscribe({
      next: (d) => { this.data.set(d); this.busy.set(false); },
      error: (e) => { this.msg.set(e.error?.message || 'Could not load the preview'); this.busy.set(false); },
    });
  }

  download(format: 'csv' | 'xlsx') {
    if (!this.valid()) return;
    this.busy.set(true);
    this.api.downloadReport(format, this.filters()).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `attendance_${this.from}_to_${this.to}${this.hasFilters() ? '_filtered' : ''}.${format}`;
        a.click();
        URL.revokeObjectURL(url);
        this.busy.set(false);
      },
      error: () => { this.msg.set('Could not download the report'); this.busy.set(false); },
    });
  }
}
