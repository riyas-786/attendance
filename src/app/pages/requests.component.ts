import { Component, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { todayKey } from '../core/time-format';
import { ApiService, AttendanceRequestItem, REQUEST_KINDS, RequestKind, requestKindLabel } from '../core/api.service';

const DAYS_BACK = 93; // the server accepts requests at most this far back

const addDays = (key: string, n: number) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const prettyDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// Staff: ask the admin to add something they could not record themselves (a missed check-in / check-out, overtime,
// weekend / holiday work, anything else). The admin decides on the "Attendance requests" page.
@Component({
    selector: 'app-requests',
    imports: [FormsModule],
    styles: [`
    .kinds { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 8px; margin-bottom: 14px; }
    .kind { border: 1px solid var(--line-strong); background: var(--card); color: var(--ink); border-radius: var(--radius); padding: 10px 14px; text-align: left; font: inherit; font-weight: 600; cursor: pointer; }
    .kind.on { border-color: var(--brand, #ed193a); box-shadow: inset 0 0 0 1px var(--brand, #ed193a); }
    .khint { margin: 0 0 14px; color: var(--muted); font-size: 14px; }
    .or { align-self: center; color: var(--muted); font-size: 13px; }
    .req { border-top: 1px solid var(--line-soft); padding: 12px 0; display: grid; gap: 4px; }
    .req:first-of-type { border-top: 0; }
    .req .top { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; justify-content: space-between; }
    .req .what { font-weight: 700; }
    .req .applied { color: var(--ok); font-size: 14px; }
    .req .why { font-size: 14px; }
  `],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
    <section class="card">
      <h2>Request attendance</h2>
      <p class="muted" style="margin-top:0">Forgot to check in or out, worked extra, or worked on a day off? Send it to the admin. Nothing changes until the admin approves it.</p>

      <div class="kinds" role="radiogroup" aria-label="What is it for?">
        @for (k of kinds; track k.key) {
          <button type="button" class="kind" role="radio" [attr.aria-checked]="form.kind === k.key" [class.on]="form.kind === k.key" (click)="form.kind = k.key">{{ k.label }}</button>
        }
      </div>
      <p class="khint">{{ hint() }}</p>

      <form class="grid" (ngSubmit)="submit()">
        <label>Date <input type="date" name="date" [(ngModel)]="form.date" [max]="today" [min]="minDate" required /></label>
        @if (form.kind !== 'checkout') {
          <label>Started at{{ needsStart() ? '' : ' (optional)' }} <input type="time" name="start" [(ngModel)]="form.start" /></label>
        }
        <label>{{ form.kind === 'checkout' ? 'Left at' : 'Finished at' }}{{ needsEnd() ? '' : ' (optional)' }} <input type="time" name="end" [(ngModel)]="form.end" /></label>
        @if (form.kind === 'overtime') {
          <label>Or extra hours <input type="number" name="hours" min="0.25" max="24" step="0.25" [(ngModel)]="form.hours" placeholder="e.g. 2.5" /></label>
        }
        <label class="wide">Reason <input type="text" name="reason" maxlength="500" [(ngModel)]="form.reason" required placeholder="What happened, what you worked on" /></label>
        @if (form.start && form.end && form.end <= form.start && form.kind !== 'checkout') {
          <p class="muted wide" style="margin:0">The finish time is earlier than the start, so it is read as the next day (work past midnight).</p>
        }
        <div><button class="btn primary" type="submit" [disabled]="busy()">{{ busy() ? 'Sending…' : 'Send request' }}</button></div>
      </form>
      @if (msg()) { <div [class]="isError() ? 'error' : 'muted'" style="margin-top:10px">{{ msg() }}</div> }
    </section>

    <section class="card">
      <h3>My requests</h3>
      @for (r of list(); track r._id) {
        <div class="req">
          <div class="top">
            <span class="what">{{ label(r.kind) }} · {{ pretty(r.date) }}</span>
            <span class="badge" [class]="r.status">{{ r.status === 'pending' ? 'waiting' : r.status }}</span>
          </div>
          <div class="muted">{{ detail(r) }}</div>
          <div class="why">{{ r.reason }}</div>
          @if (r.status === 'approved' && r.applied?.summary) { <div class="applied">✓ {{ r.applied!.summary }}</div> }
          @if (r.reviewNote) { <div class="muted">Admin: {{ r.reviewNote }}</div> }
          @if (r.status === 'pending') {
            <div><button class="btn small" type="button" (click)="cancel(r)">Cancel</button></div>
          }
        </div>
      } @empty {
        <p class="muted">No requests yet</p>
      }
    </section>
  `
})
export class RequestsComponent implements OnInit {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  kinds = REQUEST_KINDS.filter((k) => k.key !== 'overtime'); // only an admin enters overtime
  label = requestKindLabel;
  pretty = prettyDate;
  list = signal<AttendanceRequestItem[]>([]);
  msg = signal('');
  isError = signal(false);
  busy = signal(false);
  today = todayKey();
  minDate = addDays(this.today, -DAYS_BACK);
  form: { kind: RequestKind; date: string; start: string; end: string; hours: number | null; reason: string } = {
    kind: 'present', date: addDays(this.today, -1), start: '', end: '', hours: null, reason: '',
  };

  ngOnInit() {
    // History links here with ?date=YYYY-MM-DD (and optionally &kind=checkout)
    const q = this.route.snapshot.queryParamMap;
    const d = q.get('date');
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= this.today) this.form.date = d;
    const k = q.get('kind') as RequestKind | null;
    if (k && this.kinds.some((x) => x.key === k)) this.form.kind = k;
    this.load();
  }

  load() { this.api.myRequests().subscribe((l) => this.list.set(l)); }

  hint() { return REQUEST_KINDS.find((k) => k.key === this.form.kind)?.hint ?? ''; }
  needsStart() { return this.form.kind === 'present' || this.form.kind === 'offday'; }
  needsEnd() { return this.form.kind !== 'overtime' && this.form.kind !== 'other'; }

  detail(r: AttendanceRequestItem) {
    const parts: string[] = [];
    if (r.start || r.end) parts.push(r.kind === 'checkout' ? `Left at ${r.end}` : `${r.start || '?'} – ${r.end || '?'}`);
    if (r.hours) parts.push(`${r.hours} h`);
    parts.push(`sent ${new Date(r.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`);
    return parts.join(' · ');
  }

  submit() {
    const f = this.form;
    const fail = (m: string) => { this.isError.set(true); this.msg.set(m); };
    if (!f.date) return fail('Choose the date');
    if (f.date > this.today) return fail('The date cannot be in the future');
    if (this.needsStart() && !f.start) return fail('Give the time you started');
    if (this.needsEnd() && !f.end) return fail(f.kind === 'checkout' ? 'Give the time you left' : 'Give the time you finished');
    if (f.kind === 'overtime' && !(f.start && f.end) && !(Number(f.hours) > 0)) return fail('Give the extra hours, or the start and end time');
    if ((f.reason || '').trim().length < 3) return fail('Write a short reason');

    this.busy.set(true);
    this.msg.set('');
    this.api.sendRequest({
      kind: f.kind, date: f.date,
      start: f.kind === 'checkout' ? '' : f.start, end: f.end,
      hours: f.kind === 'overtime' ? f.hours : null, reason: f.reason.trim(),
    }).subscribe({
      next: () => {
        this.isError.set(false);
        this.msg.set('Request sent. You will see the decision below.');
        this.form = { ...this.form, start: '', end: '', hours: null, reason: '' };
        this.busy.set(false);
        this.load();
      },
      error: (e) => { this.busy.set(false); fail(e.error?.message || 'Could not send the request'); },
    });
  }

  cancel(r: AttendanceRequestItem) {
    this.api.cancelRequest(r._id).subscribe({ next: () => this.load(), error: () => this.load() });
  }
}
