import { Component, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ApiService, AttendanceRecord, Payroll, StaffMember } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { todayKey } from '../core/time-format';

const day = (back: number) => new Date(Date.parse(todayKey()) - back * 86400000).toISOString().slice(0, 10);
const label = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });

@Component({
    selector: 'app-admin-dashboard',
    imports: [DecimalPipe, RouterLink],
    styles: [`
    :host { display: grid; gap: 18px; }
    .card { margin: 0; min-width: 0; }
    .hero { border-radius: 18px; padding: 24px; color: #fff; background: linear-gradient(135deg, #ed1839, #7a0c3a); }
    .hero h2 { margin: 0 0 4px; }
    .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; }
    .tile { border-top: 4px solid var(--c); }
    .tile b { display: block; font-size: 30px; color: var(--c); }
    .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 18px; }
    .donut { width: 160px; height: 160px; border-radius: 50%; margin: 8px auto; -webkit-mask: radial-gradient(circle, transparent 52px, #000 53px); mask: radial-gradient(circle, transparent 52px, #000 53px); }
    .bars { display: flex; align-items: flex-end; gap: 4px; height: 160px; }
    .bars div { flex: 1; min-width: 0; text-align: center; font-size: 11px; }
    .bars i { display: block; border-radius: 6px 6px 0 0; background: linear-gradient(#22c55e, #15803d); }
    .meter { height: 8px; border-radius: 8px; background: #8883; overflow: hidden; }
    .meter i { display: block; height: 100%; background: #ed1839; }
    .row { display: flex; justify-content: space-between; gap: 8px; margin: 10px 0 4px; }
    a.row { color: inherit; text-decoration: none; padding: 8px 0; border-bottom: 1px solid #8883; }
  `],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
    <div class="hero">
      <h2>Hello, {{ auth.user()?.name }}</h2>
      <span>{{ today }} · {{ staff().length }} active staff</span>
    </div>
    @if (error()) { <div class="error">{{ error() }}</div> }

    @if (canSee) {
      <div class="tiles">
        @for (t of tiles(); track t.name) { <section class="card tile" [style.--c]="t.color">{{ t.name }}<b>{{ t.value }}</b></section> }
      </div>
      <div class="two">
        <section class="card">
          <h3>Today</h3>
          <div class="donut" role="img" aria-label="Today’s attendance" [style.background]="donut()"></div>
          @for (t of tiles(); track t.name) { <div class="row"><span><span [style.color]="t.color">●</span> {{ t.name }}</span><b>{{ t.value }}</b></div> }
        </section>
        <section class="card">
          <h3>Staff present, last 14 days</h3>
          <div class="bars">
            @for (d of trend(); track d.date) { <div [title]="d.date + ': ' + d.count">{{ d.count }}<i [style.height.px]="d.height"></i>{{ d.name }}</div> }
          </div>
          <h3>Present today by department</h3>
          @for (g of departments(); track g.name) {
            <div class="row"><span>{{ g.name }}</span><span>{{ g.present }} / {{ g.total }}</span></div>
            <div class="meter"><i [style.width.%]="100 * g.present / g.total"></i></div>
          }
        </section>
      </div>
    }

    <div class="two">
      <section class="card">
        <h3>Waiting for you</h3>
        @if (auth.can('leaves')) { <a class="row" routerLink="/admin/leaves"><span>Leave requests</span><b>{{ leaves() }}</b></a> }
        @if (auth.can('attendance_edit')) {
          <a class="row" routerLink="/admin/requests"><span>Attendance requests</span><b>{{ requests() }}</b></a>
          <a class="row" routerLink="/admin/review"><span>Auto check-out days to approve (14 days)</span><b>{{ autoPending() }}</b></a>
        }
      </section>
      @if (pay(); as p) {
        <section class="card">
          <h3>Payroll, current pay period</h3>
          <p class="muted">{{ p.from }} to {{ p.to }}</p>
          <b style="font-size: 30px">{{ p.currency }} {{ net() | number: '1.2-2' }}</b>
          <p>Net salary so far. {{ held() }} staff on hold.</p>
          <a class="btn primary" routerLink="/admin/payroll">Open Payroll Report</a>
        </section>
      }
    </div>
  `
})
export class AdminDashboardComponent implements OnInit {
  auth = inject(AuthService);
  private api = inject(ApiService);
  canSee = this.auth.can('attendance_view', 'attendance_edit');
  today = label(todayKey(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  staff = signal<StaffMember[]>([]);
  records = signal<AttendanceRecord[]>([]);
  pay = signal<Payroll | null>(null);
  leaves = signal(0);
  requests = signal(0);
  error = signal('');

  ngOnInit() {
    const error = () => this.error.set('Some figures could not be loaded. Refresh to try again.');
    this.api.staff().subscribe({ next: (s) => this.staff.set(s.filter((u) => u.role === 'staff' && u.active)), error });
    if (this.canSee) this.api.allAttendance({ from: day(13), to: day(0) }).subscribe({ next: (r) => this.records.set(r), error });
    if (this.auth.can('leaves')) this.api.allLeaves('pending').subscribe({ next: (l) => this.leaves.set(l.length), error });
    if (this.auth.can('attendance_edit')) this.api.allRequests('pending').subscribe({ next: (r) => this.requests.set(r.length), error });
    if (this.auth.can('payroll_view')) this.api.payroll().subscribe({ next: (p) => this.pay.set(p), error });
  }

  private on(date: string) { return this.records().filter((r) => r.date === date && r.user); }
  private here(r: AttendanceRecord) { return r.status === 'present' || r.status === 'late'; }

  tiles() {
    const now = this.on(day(0));
    const count = (s: string) => now.filter((r) => r.status === s).length;
    return [
      { name: 'Present', value: count('present'), color: '#16a34a' },
      { name: 'Late', value: count('late'), color: '#ca8a04' },
      { name: 'On leave', value: count('leave'), color: '#2563eb' },
      { name: 'Absent or not in', value: Math.max(0, this.staff().length - count('present') - count('late') - count('leave')), color: '#dc2626' },
    ];
  }

  donut() {
    const t = this.tiles();
    const all = t.reduce((n, x) => n + x.value, 0) || 1;
    let from = 0;
    return `conic-gradient(${t.map((x) => `${x.color} ${from}% ${(from += (100 * x.value) / all)}%`).join(', ')})`;
  }

  trend() {
    const list = Array.from({ length: 14 }, (_, i) => day(13 - i)).map((date) => ({ date, count: this.on(date).filter((r) => this.here(r)).length }));
    const max = Math.max(1, ...list.map((d) => d.count));
    return list.map((d) => ({ ...d, height: (120 * d.count) / max, name: label(d.date, { day: 'numeric' }) }));
  }

  departments() {
    const present = new Set(this.on(day(0)).filter((r) => this.here(r)).map((r) => r.user!._id));
    const map = new Map<string, { name: string; present: number; total: number }>();
    for (const u of this.staff()) {
      const name = u.department || 'No department';
      const g = map.get(name) || { name, present: 0, total: 0 };
      g.total++;
      if (present.has(u._id)) g.present++;
      map.set(name, g);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  autoPending() {
    return this.records().filter((r) => {
      const x = r as unknown as { autoApproved?: boolean; sessions?: { inMethod?: string; outMethod?: string }[] };
      return !x.autoApproved && x.sessions?.some((s) => s.outMethod === 'auto' && s.inMethod !== 'auto');
    }).length;
  }

  net() { return (this.pay()?.rows || []).reduce((n, r) => n + r.netSalary, 0); }
  held() { return (this.pay()?.rows || []).filter((r) => r.pendingAuto).length; }
}
