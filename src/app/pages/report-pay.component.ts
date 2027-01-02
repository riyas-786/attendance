import { Component, Input, OnChanges, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { ApiService, Payroll, PayrollQuery, PayrollRow } from '../core/api.service';

const sum = (r: PayrollRow, type: string, label = '') =>
  r.adjustments.filter((a) => a.type === type && (!label || (!a.id && a.label === label))).reduce((n, a) => n + a.amount, 0);

const figures = (r: PayrollRow) => {
  const ot = sum(r, 'earning', 'Overtime (hours)');
  const holiday = sum(r, 'earning', 'Holiday OT');
  const double = sum(r, 'earning', 'Double duty');
  return {
    basic: r.baseSalary, ot, holiday, double,
    other: sum(r, 'earning') - ot - holiday - double,
    deductions: r.deduction + sum(r, 'deduction'),
    net: r.netSalary,
  };
};

const COLUMNS = [
  { key: 'basic', label: 'Basic pay' }, { key: 'ot', label: 'OT hours pay' }, { key: 'holiday', label: 'Day-off OT' },
  { key: 'double', label: 'Double duty' }, { key: 'other', label: 'Other earnings' }, { key: 'deductions', label: 'Deductions' },
  { key: 'net', label: 'Net salary' },
] as const;

// Salary totals and per-person figures for the same dates and people as the report above
@Component({
    selector: 'app-report-pay',
    imports: [DecimalPipe],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
    @if (error()) { <div class="error">{{ error() }}</div> }
    @if (data(); as d) {
      <h3>Salary for these filters ({{ d.currency }})</h3>
      <div class="pay-stats">
        @for (c of columns; track c.key) { <div class="pstat" [class.net]="c.key === 'net'"><span>{{ c.label }}</span><b>{{ total(c.key) | number: '1.2-2' }}</b></div> }
      </div>
      @if (held()) { <p class="error">{{ held() }} staff pending auto check-out approval: their net salary shows as 0.</p> }
      <div class="table-wrap card" style="margin-top: 12px">
        <table class="plain">
          <thead><tr><th>Employee</th><th>Days worked</th>@for (c of columns; track c.key) { <th>{{ c.label }}</th> }</tr></thead>
          <tbody>
            @for (x of rows(); track x.row.userId) {
              <tr><td><b>{{ x.row.name }}</b></td><td>{{ x.row.worked }}</td>@for (c of columns; track c.key) { <td>{{ x.f[c.key] | number: '1.2-2' }}</td> }</tr>
            } @empty { <tr><td [attr.colspan]="columns.length + 2" class="muted">No salary figures for these filters</td></tr> }
          </tbody>
        </table>
      </div>
    }
  `
})
export class ReportPayComponent implements OnChanges {
  @Input() query: PayrollQuery & { salaryMode?: string } = {};
  private api = inject(ApiService);
  columns = COLUMNS;
  data = signal<Payroll | null>(null);
  rows = signal<{ row: PayrollRow; f: ReturnType<typeof figures> }[]>([]);
  error = signal('');
  private request = 0;

  ngOnChanges() {
    const { from, to, ...who } = this.query;
    const id = ++this.request;
    this.error.set('');
    this.data.set(null);
    if (!from || !to) return;
    const show = (d: Payroll) => {
      if (id !== this.request) return;
      this.data.set(d);
      this.rows.set(d.rows.map((row) => ({ row, f: figures(row) })));
    };
    const fail = (e: { error?: { message?: string } }) => { if (id === this.request) this.error.set(e.error?.message || 'Could not load the salary figures'); };
    // a whole pay month is asked for by its name, so it matches Payroll Report; other dates as a range
    this.api.payroll({ ...who, month: to.slice(0, 7) }).subscribe({
      next: (d) => (d.from === from && d.to === to ? show(d) : this.api.payroll({ ...who, from, to }).subscribe({ next: show, error: fail })),
      error: fail,
    });
  }

  total(key: (typeof COLUMNS)[number]['key']) { return this.rows().reduce((n, x) => n + x.f[key], 0); }
  held() { return this.rows().filter((x) => x.row.pendingAuto).length; }
}
