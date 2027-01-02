import { Component, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService, AttendanceRequestItem, RequestAction, RequestReview, requestKindLabel } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { initials } from '../core/initials';

const prettyDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

interface Decision {
  action: RequestAction;
  start: string;
  end: string;
  status: '' | 'present' | 'late';
  percent: number | null;
  label: string;
  amount: number | null;
  note: string;
}

// Admin: staff requests to add a missed check-in / check-out, overtime, weekend / holiday work or anything else.
// Approving applies it the way the admin chooses: attendance times, weekend / holiday OT, an amount added to salary, or no change.
@Component({
    selector: 'app-requests-admin',
    imports: [FormsModule, DecimalPipe],
    styles: [`
    .rq { display: grid; grid-template-columns: minmax(220px, 1fr) minmax(280px, 1.4fr); gap: 16px 24px; }
    @media (max-width: 860px) { .rq { grid-template-columns: 1fr; } }
    .rq + .rq { margin-top: 0; }
    .ask .kind { font-weight: 700; font-size: 16px; margin: 8px 0 2px; }
    .ask .when { font-weight: 600; }
    .ask .reason { margin-top: 8px; background: var(--surface-2); border-radius: var(--radius); padding: 10px 12px; font-size: 14px; }
    .now { margin-top: 10px; font-size: 14px; }
    .now b { font-weight: 700; }
    .apply { display: grid; gap: 10px; align-content: start; }
    .apply .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; }
    .apply .row label { margin: 0; flex: 1 1 130px; }
    .apply select.how { width: 100%; }
    .sugg { font-size: 13px; color: var(--muted); }
    .sugg button { margin-left: 6px; }
    .warn { font-size: 13px; color: var(--warn); }
    .done { color: var(--ok); font-weight: 600; }
    .tag { display: inline-block; border-radius: 99px; padding: 1px 8px; font-size: 12px; font-weight: 700; background: var(--warn-soft); color: var(--warn); margin-left: 6px; }
  `],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
    <section class="pay-page">
      <header class="pay-head">
        <div class="pay-title">
          <h2>Attendance requests</h2>
          <div class="pay-meta">
            <span class="muted">Staff asking to add a missed check-in or check-out, overtime, weekend / holiday work or anything else. {{ list().length }} shown.</span>
          </div>
        </div>
        <div class="chips-row">
          @for (o of options; track o.key) {
            <button type="button" class="pill-btn" [class.on]="filter === o.key" (click)="filter = o.key; load()">{{ o.label }}</button>
          }
        </div>
      </header>

      @if (msg()) { <div class="error">{{ msg() }}</div> }

      @for (r of list(); track r._id) {
        <div class="card rq">
          <div class="ask">
            <div class="emp">
              <span class="avatar" aria-hidden="true">{{ ini(r.user?.name || '') }}</span>
              <div class="emp-text"><b>{{ r.user?.name }}</b><span class="muted">{{ r.user?.department || 'No department' }}{{ r.user?.employeeId ? ' · ' + r.user?.employeeId : '' }}</span></div>
            </div>
            <div class="kind">{{ label(r.kind) }}</div>
            <div class="when">{{ pretty(r.date) }}@if (r.offDay) { <span class="tag">weekend / holiday</span> }</div>
            <div class="muted">{{ asked(r) }}</div>
            <div class="reason">{{ r.reason }}</div>
            <div class="now">
              On record that day:
              @if (r.current; as c) {
                <b>{{ c.status }}{{ c.halfDay ? ' (half day)' : '' }}</b>{{ c.auto ? ' · auto attendance' : '' }}
                @if (c.sessions.length) {
                  · @for (s of c.sessions; track $index) { <span>{{ s.in }}–{{ s.out || 'still open' }}{{ s.outMethod === 'auto' ? ' (auto out)' : '' }}{{ $last ? '' : ', ' }}</span> }
                  · {{ c.hours }} h
                }
              } @else {
                <b>nothing</b> (no check-in)
              }
            </div>
          </div>

          <div class="apply">
            @if (r.status === 'pending') {
              @if (form[r._id]; as f) {
                <label>Apply as
                  <select class="how" [(ngModel)]="f.action" [name]="'how' + r._id">
                    <option value="attendance">Add to attendance (check-in / check-out times)</option>
                    <option value="offday" [disabled]="!r.offDay">Weekend / holiday duty, paid as OT{{ r.offDay ? '' : ' (not a day off)' }}</option>
                    <option value="earning" [disabled]="!canPay">Add an amount to salary (Overtime, Over duty …){{ canPay ? '' : ' (needs payroll permission)' }}</option>
                    <option value="none">Approve only (no change)</option>
                  </select>
                </label>

                @if (f.action === 'attendance' || f.action === 'offday') {
                  <div class="row">
                    <label>Check in <input type="time" [(ngModel)]="f.start" [name]="'s' + r._id" /></label>
                    <label>Check out <input type="time" [(ngModel)]="f.end" [name]="'e' + r._id" /></label>
                    <label>Status
                      <select [(ngModel)]="f.status" [name]="'st' + r._id">
                        <option value="">From their duty</option>
                        <option value="present">Present</option>
                        <option value="late">Late</option>
                      </select>
                    </label>
                    @if (f.action === 'offday') {
                      <label>Pay % <input type="number" min="1" max="100" [(ngModel)]="f.percent" [name]="'p' + r._id" /></label>
                    }
                  </div>
                  <div class="sugg">
                    @if (!f.start) { Only a check-out time: it closes the last check-in of that day. }
                    @else { This time is added to the day{{ r.current?.auto ? ' (replacing the automatic attendance)' : '' }}. A check-out earlier than the check-in means the next day. }
                    @if (f.action === 'attendance' && r.offDay) { <div class="warn">This is a weekend / holiday: added as attendance it waits for your OT decision on Payroll Report. Choose “Weekend / holiday duty” to pay it now.</div> }
                  </div>
                }

                @if (f.action === 'earning') {
                  <div class="row">
                    <label>Item
                      <input type="text" list="earning-names" maxlength="60" [(ngModel)]="f.label" [name]="'l' + r._id" />
                    </label>
                    <label>Amount{{ r.suggest ? ' (' + r.suggest.currency + ')' : '' }} <input type="number" min="0.01" step="0.01" [(ngModel)]="f.amount" [name]="'a' + r._id" /></label>
                  </div>
                  @if (r.suggest; as sg) {
                    @if (sg.amount > 0) {
                      <div class="sugg">Suggested: {{ hoursOf(r) }} h × {{ sg.hourRate | number: '1.0-2' }} per hour × OT rate {{ sg.otMultiplier }} = <b>{{ sg.amount | number: '1.0-2' }}</b>
                        <button type="button" class="btn small" (click)="f.amount = sg.amount">Use</button></div>
                    } @else if (sg.hourRate === 0) {
                      <div class="sugg">No salary is set for this person, so no amount can be suggested.</div>
                    }
                  }
                  <div class="sugg">Added on Payroll Report as an extra earning dated {{ r.date }}, with the request as its narration.</div>
                }

                @if (f.action === 'none') {
                  <div class="sugg">Marks the request approved without changing attendance or salary (for example if you already fixed it yourself).</div>
                }

                <div class="decide">
                  <input class="note" type="text" placeholder="Note to staff (optional)" maxlength="300" [(ngModel)]="f.note" [name]="'n' + r._id" />
                  <button class="btn small primary" type="button" [disabled]="busy() === r._id" (click)="decide(r, 'approved')">Approve</button>
                  <button class="btn small" type="button" [disabled]="busy() === r._id" (click)="decide(r, 'rejected')">Reject</button>
                </div>
              }
            } @else {
              <div><span class="badge" [class]="r.status">{{ r.status }}</span></div>
              @if (r.applied?.summary) { <div class="done">✓ {{ r.applied!.summary }}</div> }
              <div class="muted">{{ r.reviewedBy?.name }}{{ r.reviewNote ? ' · ' + r.reviewNote : '' }}</div>
            }
          </div>
        </div>
      } @empty {
        <div class="card muted">{{ filter === 'pending' ? 'No requests waiting' : 'Nothing here' }}</div>
      }

      <datalist id="earning-names">
        <option value="Overtime"></option>
        <option value="Over duty"></option>
        <option value="Allowance"></option>
        <option value="Incentive"></option>
      </datalist>
    </section>
  `
})
export class RequestsAdminComponent implements OnInit {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  readonly canPay = this.auth.can('payroll_edit');
  list = signal<AttendanceRequestItem[]>([]);
  msg = signal('');
  busy = signal('');
  filter = 'pending';
  form: Record<string, Decision> = {};
  ini = initials;
  label = requestKindLabel;
  pretty = prettyDate;
  options = [
    { key: 'pending', label: 'Waiting' },
    { key: 'approved', label: 'Approved' },
    { key: 'rejected', label: 'Rejected' },
    { key: '', label: 'All' },
  ];

  ngOnInit() { this.load(); }

  load() {
    this.api.allRequests(this.filter).subscribe({
      next: (l) => {
        l.forEach((r) => { if (r.status === 'pending' && !this.form[r._id]) this.form[r._id] = this.defaults(r); });
        this.list.set(l);
      },
      error: (e) => this.msg.set(e.error?.message || 'Could not load the requests'),
    });
  }

  // what the request asks for decides the starting choice; the admin can change any of it
  private defaults(r: AttendanceRequestItem): Decision {
    const d: Decision = { action: 'none', start: r.start || '', end: r.end || '', status: '', percent: 100, label: 'Overtime', amount: null, note: '' };
    if (r.kind === 'present' || r.kind === 'checkout') d.action = 'attendance';
    else if (r.kind === 'offday') d.action = r.offDay ? 'offday' : 'attendance';
    else if (r.kind === 'overtime') {
      if (this.canPay) { d.action = 'earning'; d.amount = r.suggest?.amount || null; }
      else if (r.start || r.end) d.action = 'attendance';
    }
    if (r.kind === 'offday' && !r.offDay) d.label = 'Over duty';
    return d;
  }

  hoursOf(r: AttendanceRequestItem) {
    if (r.hours) return r.hours;
    if (!r.start || !r.end) return 0;
    const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    let diff = m(r.end) - m(r.start);
    if (diff <= 0) diff += 1440;
    return Math.round((diff / 60) * 100) / 100;
  }

  asked(r: AttendanceRequestItem) {
    const parts: string[] = [];
    if (r.kind === 'checkout') parts.push(`Left at ${r.end}`);
    else if (r.start || r.end) parts.push(`${r.start || '?'} – ${r.end || '?'}`);
    if (r.hours) parts.push(`${r.hours} extra hour${r.hours === 1 ? '' : 's'}`);
    parts.push(`sent ${new Date(r.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`);
    return parts.join(' · ');
  }

  decide(r: AttendanceRequestItem, decision: 'approved' | 'rejected') {
    const f = this.form[r._id];
    this.msg.set('');
    const body: RequestReview = { decision, note: f?.note || '' };
    if (decision === 'approved' && f) {
      Object.assign(body, { action: f.action, start: f.start, end: f.end, status: f.status, percent: f.percent, label: f.label, amount: f.amount });
    }
    this.busy.set(r._id);
    this.api.reviewRequest(r._id, body).subscribe({
      next: () => { this.busy.set(''); delete this.form[r._id]; this.load(); },
      error: (e) => { this.busy.set(''); this.msg.set(`${r.user?.name || 'Request'}: ${e.error?.message || 'Could not save the decision'}`); this.load(); },
    });
  }
}
