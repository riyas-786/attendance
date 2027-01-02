import { Component, Input, OnChanges, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { ApiService, Payroll, PayrollRow } from '../core/api.service';

// Earnings, deductions and net salary of one person for the dates shown, as on the salary slip
@Component({
    selector: 'app-pay-summary',
    imports: [DecimalPipe],
    styles: [`
    .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 16px; }
    .line { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; border-bottom: 1px solid #8883; }
    .total { font-weight: 700; }
    .net { font-size: 18px; margin-top: 12px; border: 0; }
  `],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
    <section class="card">
      <h3>Salary for these dates</h3>
      @if (error()) { <div class="error">{{ error() }}</div> }
      @if (row(); as r) {
        @if (r.pendingAuto) { <p class="error">Pending: approve the auto check-outs above to release the net salary.</p> }
        <div class="cols">
          <div>
            <b>Earnings</b>
            <div class="line"><span>Basic pay @if (r.payType !== 'monthly' || r.payMethod === 'days') { <small class="muted">{{ r.paidDays }} of {{ r.workingDays }} days</small> }</span><span>{{ r.baseSalary | number: '1.2-2' }}</span></div>
            @for (a of items('earning'); track $index) { <div class="line"><span>{{ a.label }}</span><span>{{ a.amount | number: '1.2-2' }}</span></div> }
            <div class="line total"><span>Total earnings</span><span>{{ r.baseSalary + sum('earning') | number: '1.2-2' }}</span></div>
          </div>
          <div>
            <b>Deductions</b>
            <div class="line"><span>Attendance deduction</span><span>{{ r.deduction | number: '1.2-2' }}</span></div>
            @for (a of items('deduction'); track $index) { <div class="line"><span>{{ a.label }}</span><span>{{ a.amount | number: '1.2-2' }}</span></div> }
            <div class="line total"><span>Total deductions</span><span>{{ r.deduction + sum('deduction') | number: '1.2-2' }}</span></div>
          </div>
        </div>
        <div class="line total net"><span>Net salary payable</span><span>{{ currency() }} {{ r.netSalary | number: '1.2-2' }}</span></div>
      } @else if (!error()) { <p class="muted">No salary figures for this person and these dates.</p> }
    </section>
  `
})
export class PaySummaryComponent implements OnChanges {
  @Input() userId = '';
  @Input() from = '';
  @Input() to = '';
  @Input() version: unknown; // changes when attendance or items are saved
  @Input() itemsVersion = 0;
  private api = inject(ApiService);
  row = signal<PayrollRow | null>(null);
  currency = signal('');
  error = signal('');
  private request = 0;

  ngOnChanges() {
    const id = ++this.request; // only the newest answer is shown
    const show = (d: Payroll) => {
      if (id !== this.request) return;
      this.currency.set(d.currency);
      this.row.set(d.rows.find((r) => r.userId === this.userId) || null);
    };
    const fail = (e: { error?: { message?: string } }) => { if (id === this.request) { this.row.set(null); this.error.set(e.error?.message || 'Could not load the salary'); } };
    this.error.set('');
    // a whole pay month is asked for by its name, so it matches Payroll exactly; other dates as a range
    this.api.payroll({ month: this.to.slice(0, 7), userId: this.userId }).subscribe({
      next: (d) => {
        if (d.from === this.from && d.to === this.to) show(d);
        else this.api.payroll({ from: this.from, to: this.to, userId: this.userId }).subscribe({ next: show, error: fail });
      },
      error: fail,
    });
  }

  items(type: string) { return (this.row()?.adjustments || []).filter((a) => a.type === type); }
  sum(type: string) { return this.items(type).reduce((n, a) => n + a.amount, 0); }
}
