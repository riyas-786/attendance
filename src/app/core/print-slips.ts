import { SlipData } from './api.service';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (iso: string) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
// fixed column widths (in %), so every table on the slip lines up
const table = (widths: number[], head: string[], rows: unknown[][], cls = '') =>
  `<table class="${cls}"><colgroup>${widths.map((w) => `<col style="width:${w}%">`).join('')}</colgroup>
  <tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</table>`;
const PAY = [30, 50, 20];
// one A4 slip per employee, printed by the browser
export function printSlips(d: SlipData, attendance: boolean) {
  const pages = d.slips.map(({ row, joinDate, basic, words, dayCells, details }) => {
    const items = (type: string) => row.adjustments.filter((a) => a.type === type).map((a) => [a.label, [day(a.date), a.note].filter(Boolean).join(' - '), money(a.amount)]);
    const earnings = [['Basic pay', basic, money(row.baseSalary)], ...items('earning')];
    const byDay = row.payMethod === 'days' || row.payType !== 'monthly';
    const why = [
      !byDay && row.absent ? `${row.absent} absent` : '',
      !byDay && row.unpaidLeave ? `${row.unpaidLeave} unpaid leave` : '',
      row.lateDeductionDays ? `late ${row.lateDeductionDays} day(s)` : '',
    ].filter(Boolean).join(', ') || 'None';
    const deductions = [['Attendance deduction', why, money(row.deduction)], ...items('deduction')];
    const total = (type: string, start: number) => row.adjustments.filter((a) => a.type === type).reduce((n, a) => n + a.amount, start);
    earnings.push(['Total earnings', '', money(total('earning', row.baseSalary))]);
    deductions.push(['Total deductions', '', money(total('deduction', row.deduction))]);
    let html = `<section><h1>${esc(d.company)}<span>SALARY SLIP</span></h1>
      <p>${esc(d.title)} (${day(d.from)} - ${day(d.to)})</p>
      ${table([30, 25, 25, 20], ['Employee', 'Employee ID', 'Department', 'Joined'], [[row.name, row.employeeId || '-', row.department || '-', day(joinDate) || '-']])}
      <h2>Earnings</h2>${table(PAY, ['Item', 'Details', d.currency], earnings, 'pay')}
      <h2>Deductions</h2>${table(PAY, ['Item', 'Details', d.currency], deductions, 'pay')}
      <h3>Net salary payable: ${esc(d.currency)} ${money(row.netSalary)}</h3><p>${esc(words)}</p>`;
    if (row.shortfall) html += `<p>Not recovered this period: ${esc(d.currency)} ${money(row.shortfall)}</p>`;
    if (attendance) {
      html += `<h2>Attendance</h2>
        ${table([17, 17, 17, 16, 16, 17], ['Present', 'Paid leave', 'Unpaid leave', 'Absent', 'Late', 'Working days'], [[row.worked, row.paidLeave, row.unpaidLeave, row.absent, row.late, row.workingDays]])}
        <div class="days">${dayCells.map((c) => `<div>${Number(c.date.slice(8))}<b>${esc(c.mark) || '&nbsp;'}</b></div>`).join('')}</div>
        ${table([18, 14, 16, 20, 10, 22], ['Date', 'Check in', 'Check out', 'Check-out type', 'Hours', 'Extra duty'], details.map((x) => [day(x.date), x.in, x.out, x.type, x.hours, x.extra]))}`;
    }
    return html + '<p class="sign"><span>Employee signature</span><span>Authorised signature</span></p></section>';
  });

  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0';
  frame.onload = () => {
    const w = frame.contentWindow!;
    w.onafterprint = () => frame.remove();
    w.focus();
    w.print();
  };
  frame.srcdoc = `<!doctype html><meta charset="utf-8"><title>Salary slips</title><style>
    @page { size: A4; margin: 12mm; }
    body { font: 12px Arial, sans-serif; margin: 0; color: #111; }
    section + section { break-before: page; }
    h1 { font-size: 20px; display: flex; justify-content: space-between; border-bottom: 3px solid #111; padding-bottom: 6px; }
    h1 span { font-size: 14px; } h2 { font-size: 13px; margin: 12px 0 4px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 6px; }
    table { table-layout: fixed; }
    th, td { border: 1px solid #bbb; padding: 4px 6px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
    th { background: #eee; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .pay th:last-child, .pay td:last-child { text-align: right; }
    .pay tr:last-child td { font-weight: bold; }
    tr { break-inside: avoid; }
    .days { display: grid; grid-template-columns: repeat(11, 1fr); gap: 2px; margin: 6px 0; text-align: center; font-size: 10px; }
    .days div { border: 1px solid #bbb; padding: 2px; } .days b { display: block; }
    .sign { display: flex; justify-content: space-between; margin-top: 40px; break-inside: avoid; }
    .sign span { border-top: 1px solid #111; padding-top: 4px; width: 40%; }
  </style>${pages.join('')}`;
  document.body.appendChild(frame);
}
