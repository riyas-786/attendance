import { Component, HostListener, OnDestroy, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { initials } from '../core/initials';
import { ApiService, PayType, Shift, StaffMember, WorkLocation } from '../core/api.service';

import { OffSet } from '../core/api.service';

@Component({
    selector: 'app-staff',
    imports: [FormsModule, DecimalPipe],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
    <section class="pay-page">
      <header class="pay-head">
        <div class="pay-title">
          <h2>Staff</h2>
          <div class="pay-meta"><span class="muted">Add people, set their pay, duty time and where they may check in.</span></div>
        </div>
        <div class="pay-downloads">
          <button class="btn primary" type="button" (click)="openAdd()">Add staff member</button>
        </div>
      </header>

      @if (msg()) { <div class="flash">{{ msg() }}</div> }

      <div class="pay-stats">
        <div class="pstat"><span>Active</span><b>{{ countBy('active') }}</b></div>
                <div class="pstat"><span>Auto attendance</span><b style="color: var(--warn)">{{ countBy('auto') }}</b></div>
        <div class="pstat net"><span>Total people</span><b>{{ shown().length }}</b></div>
      </div>

      <div class="table-wrap card stackable">
      <label style="display:flex;flex-direction:row;gap:8px;align-items:center;margin:8px 12px"><input type="checkbox" style="width:auto" [(ngModel)]="showInactive" /> Show inactive staff (to activate them again)</label>
      <table class="plain" style="min-width:980px">
        <thead>
          <tr><th>Employee</th><th>Role</th><th>Pay</th><th>Duty time</th><th>Check-in places</th><th>Phone lock</th><th>Status</th><th></th></tr>
        </thead>
        <tbody>
          @for (u of shown(); track u._id) {
            <tr [class.inactive-row]="!u.active">
              <td>
                <div class="emp">
                  <span class="avatar" aria-hidden="true">{{ ini(u.name) }}</span>
                  <div class="emp-text"><b>{{ u.name }}</b><span class="muted">{{ u.department || 'No department' }}{{ u.employeeId ? ' · ' + u.employeeId : '' }}</span><span class="muted">{{ u.email }}</span></div>
                </div>
              </td>
              <td data-label="Role"><span class="badge" style="text-transform:capitalize">{{ u.role }}</span></td>
              <td data-label="Pay">
                @if (u.baseSalary) { <b>{{ u.baseSalary | number: '1.2-2' }}</b><div class="muted">{{ payUnit(u.payType) }}</div> } @else { <span class="muted">—</span> }
              </td>
              <td data-label="Duty time">{{ shiftLabel(u) }}</td>
              <td data-label="Check-in places">{{ placesLabel(u) }}</td>
              <td data-label="Phone lock">
                @if (u.role !== 'staff') { <span class="muted">—</span> }
                @else if (u.autoAttendance) { <span class="badge late" title="Recorded automatically, no phone needed">Auto attendance</span> }
                @else if (u.deviceLock === false) { <span class="muted">Not locked</span> }
                @else if (u.hasDevice) {
                  <span class="badge present">Registered</span>
                  <button class="btn small" (click)="resetDevice(u)">Reset</button>
                } @else { <span class="muted">Not yet</span> }
              </td>
              <td data-label="Status"><span class="badge" [class]="u.active ? 'present' : 'absent'">{{ u.active ? 'active' : 'inactive' }}</span></td>
              <td class="row-actions">
                <button class="btn small" (click)="startEdit(u)">Edit</button>
                <button class="btn small" (click)="toggle(u)">{{ u.active ? 'Deactivate' : 'Activate' }}</button>
              </td>
            </tr>
          }
        </tbody>
      </table>
      </div>
      <p class="muted" style="margin:0">“Default” means the duty time or office from <b>Settings</b> is used.</p>
    </section>

    @if (editing(); as u) {
      <div class="modal-back">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="edit-title">
          <header class="modal-head">
            <span class="avatar" aria-hidden="true">{{ ini(u.name) }}</span>
            <div class="modal-title"><h3 id="edit-title">Edit {{ u.name }}</h3><span class="muted">{{ u.email }}</span></div>
            <button class="icon-btn" type="button" (click)="closeEdit()" aria-label="Close" title="Close (Esc)">✕</button>
          </header>
          <div class="modal-body edit-card">
        <div class="group">
          <p class="group-title">Details</p>
          <div class="grid">
            <label>Full name <input [(ngModel)]="e.name" name="ename" required /></label>
            <label>Email <input type="email" [(ngModel)]="e.email" name="eemail" required /></label>
            <label>Role
              <select [(ngModel)]="e.role" name="erole">
                <option value="staff">Staff</option>
                <option value="admin">Admin</option>
                <option value="owner">Owner (view attendance only)</option>
                <option value="accountant">Accountant (you choose what they can use)</option>
              </select>
            </label>
            <label>Employee ID <input [(ngModel)]="e.employeeId" name="eempid" /></label>
            <label>Department <input [(ngModel)]="e.department" name="edept" /></label>
            <label>New password (leave blank to keep) <input type="password" [(ngModel)]="e.password" name="epass" minlength="6" placeholder="At least 6 characters" autocomplete="new-password" /></label>
          </div>
        </div>

        <div class="group">
          <p class="group-title">Pay</p>
          <div class="grid">
            <label>Paid by
              <select [(ngModel)]="e.payType" name="epay">
                <option value="monthly">Monthly salary</option>
                <option value="daily">Per day worked</option>
                <option value="hourly">Per hour worked</option>
              </select>
            </label>
            <label>{{ payLabel(e.payType) }} <input type="number" min="0" step="0.01" [(ngModel)]="e.salary" name="esal" /></label>
            <label>A changed salary applies from (pay month) <input type="month" [(ngModel)]="e.salaryFrom" name="esalfrom" /></label>
            <label>Days off
              <select [(ngModel)]="e.offSet" name="eoffset">
                <option value="">Company setting</option>
                @if (e.offSet === 'custom') { <option value="custom">Own setting (keep)</option> }
                @for (s of offSets(); track s._id) { <option [value]="s._id">{{ s.name }}</option> }
              </select>
            </label>
            @if (e.payType === 'monthly') {
              <label>Monthly pay method
                <select [(ngModel)]="e.monthlyMethod" name="emethod">
                  <option value="">Use the default (Settings)</option>
                  <option value="fixed">Fixed salary</option>
                  <option value="days">By days present</option>
                </select>
              </label>
            }
            <label>Company <input [(ngModel)]="e.company" name="ecompany" maxlength="60" placeholder="e.g. TP Group" /></label>
            <label>Salary balance paid by
              <select [(ngModel)]="e.salaryMode" name="emode">
                <option value="bank">Bank</option>
                <option value="cash">Cash</option>
              </select>
            </label>
          </div>
          <details style="margin-top:10px">
            <summary>Salary history (earlier months keep their old salary)</summary>
            @for (h of u.salaryHistory ?? []; track h.from) {
              <div class="row">
                <span>{{ h.from ? 'From ' + h.from : 'Earlier months' }}: <b>{{ h.baseSalary | number: '1.2-2' }}</b> {{ payUnit(h.payType) }}</span>
                @if (h.from) { <button class="btn small" type="button" (click)="removeSalary(u, h.from)">Remove</button> }
              </div>
            } @empty { <p class="muted">No changes recorded: every month uses the salary above.</p> }
            <div class="row">
              <label>From month (empty = earlier months) <input type="month" [(ngModel)]="past.from" name="pfrom" /></label>
              <label>Salary <input type="number" min="0" step="0.01" [(ngModel)]="past.salary" name="psal" /></label>
              <button class="btn" type="button" [disabled]="past.salary === null" (click)="addSalary(u)">Save to history</button>
            </div>
          </details>
        </div>

        @if (e.role === 'accountant') {
          <div class="group">
            <div class="perm-box">
              <b>Accountant permissions</b>
              <span class="muted"> Changes apply the next time they open the app.</span>
              @for (p of permissionOptions; track p.key) {
                <label class="check"><input type="checkbox" [name]="'eperm-' + p.key" [ngModel]="e.permissions.includes(p.key)" (ngModelChange)="e.permissions = togglePerm(e.permissions, p.key)" /> {{ p.label }}</label>
              }
            </div>
          </div>
        }

        <div class="group">
          <p class="group-title">Work</p>
          <div class="grid">
            <label>Join date (optional) <input type="date" [(ngModel)]="e.joinDate" name="ejoin" /></label>
            <label>Duty
              <select [(ngModel)]="e.shift" name="eshift">
                <option value="">Default (from Settings)</option>
                @for (s of shifts(); track s._id) { <option [value]="s._id">{{ s.name }} · {{ s.workStart }}, {{ s.hours }} hours</option> }
              </select>
            </label>
            <label>WhatsApp number <input type="tel" [(ngModel)]="e.phone" name="ephone" placeholder="country code + number, e.g. 919876543210" /></label>
          </div>
          <div style="margin-top:12px">
            <label class="check"><input type="checkbox" [(ngModel)]="e.autoAttendance" name="eauto" /> Auto attendance (no smartphone): recorded present for their duty every working day. Mark leave or absence on the Payroll page for the days they do not come.</label>
            <label class="check"><input type="checkbox" [(ngModel)]="e.deviceLock" name="edev" /> Lock to one phone or browser (stops someone else signing in as this person from their own phone)</label>
          </div>
        </div>

        <div class="group">
          <p class="group-title">Where can they check in?</p>
          <label class="check"><input type="checkbox" [(ngModel)]="e.anyLocation" name="eany" /> Anywhere (field or remote staff, no location check)</label>
          @if (!e.anyLocation) {
            <div class="days">
              @for (l of locations(); track l._id) {
                <label class="pill-check">
                  <input type="checkbox" [checked]="e.locations.includes(l._id)" (change)="toggleLocation(l._id)" [name]="'loc' + l._id" />
                  {{ l.name }}
                </label>
              } @empty {
                <span class="muted">No locations yet. Add them on the “Locations &amp; duties” page.</span>
              }
            </div>
            <p class="muted">They can check in at any ticked place. If none is ticked, the default office from Settings is used.</p>
          }
        </div>

          </div>
          <footer class="modal-foot">
            @if (editMsg()) { <span class="error modal-msg">{{ editMsg() }}</span> }
            <button class="btn" type="button" (click)="closeEdit()">Cancel</button>
            <button class="btn primary" type="button" (click)="saveEdit(u)">Save changes</button>
          </footer>
        </div>
      </div>
    }

    @if (adding()) {
      <div class="modal-back">
        <form class="modal" role="dialog" aria-modal="true" aria-labelledby="add-title" (ngSubmit)="add()">
          <header class="modal-head">
            <span class="avatar" aria-hidden="true">+</span>
            <div class="modal-title"><h3 id="add-title">Add staff member</h3><span class="muted">You can set duty time and check-in places afterwards with Edit.</span></div>
            <button class="icon-btn" type="button" (click)="closeAdd()" aria-label="Close" title="Close (Esc)">✕</button>
          </header>
          <div class="modal-body edit-card">
            <div class="group">
              <p class="group-title">Account</p>
              <div class="grid">
                <label>Full name <input name="name" [(ngModel)]="form.name" required /></label>
                <label>Email <input name="email" type="email" [(ngModel)]="form.email" required /></label>
                <label>Temporary password <input name="password" type="password" placeholder="At least 6 characters" [(ngModel)]="form.password" required minlength="6" /></label>
                <label>Role
                  <select name="role" [(ngModel)]="form.role">
                    <option value="staff">Staff</option>
                    <option value="admin">Admin</option>
                    <option value="owner">Owner (view attendance only)</option>
                    <option value="accountant">Accountant (you choose what they can use)</option>
                  </select>
                </label>
                <label>Employee ID <input name="employeeId" [(ngModel)]="form.employeeId" /></label>
                <label>Department <input name="department" [(ngModel)]="form.department" /></label>
              </div>
            </div>

            @if (form.role === 'accountant') {
              <div class="group">
                <div class="perm-box">
                  <b>Accountant permissions</b>
                  <span class="muted"> Tick what this accountant may use. Nothing else is visible to them.</span>
                  @for (p of permissionOptions; track p.key) {
                    <label class="check"><input type="checkbox" [name]="'perm-' + p.key" [ngModel]="form.permissions.includes(p.key)" (ngModelChange)="form.permissions = togglePerm(form.permissions, p.key)" /> {{ p.label }}</label>
                  }
                </div>
              </div>
            }

            <div class="group">
              <p class="group-title">Pay</p>
              <div class="grid">
                <label>Paid by
                  <select name="payType" [(ngModel)]="form.payType">
                    <option value="monthly">Paid monthly</option>
                    <option value="daily">Paid per day</option>
                    <option value="hourly">Paid per hour</option>
                  </select>
                </label>
                <label>{{ payLabel(form.payType) }} <input name="baseSalary" type="number" min="0" step="0.01" [(ngModel)]="form.baseSalary" /></label>
                <label>Salary paid by
                  <select name="salaryMode" [(ngModel)]="form.salaryMode">
                    <option value="bank">Bank</option>
                    <option value="cash">Cash</option>
                  </select>
                </label>
                <label>Company <input name="company" maxlength="60" placeholder="e.g. TP Group" [(ngModel)]="form.company" /></label>
              </div>
            </div>

            <div class="group">
              <p class="group-title">Contact and joining</p>
              <div class="grid">
                <label>WhatsApp number <input name="phone" type="tel" placeholder="country code + number, e.g. 919876543210" [(ngModel)]="form.phone" /></label>
                <label>Join date <input name="joinDate" type="date" [(ngModel)]="form.joinDate" /></label>
              </div>
            </div>
          </div>
          <footer class="modal-foot">
            @if (addErr()) { <span class="error modal-msg">{{ addErr() }}</span> }
            <button class="btn" type="button" (click)="closeAdd()">Cancel</button>
            <button class="btn primary" type="submit">Add staff member</button>
          </footer>
        </form>
      </div>
    }
  `
})
export class StaffComponent implements OnInit, OnDestroy {
  private api = inject(ApiService);
  ini = initials;
  staff = signal<StaffMember[]>([]);
  shifts = signal<Shift[]>([]);
  locations = signal<WorkLocation[]>([]);
  msg = signal('');
  editMsg = signal('');
  adding = signal(false);
  addErr = signal('');
  editing = signal<StaffMember | null>(null);
  offSets = signal<OffSet[]>([]);
  e = { salaryFrom: '', offSet: '', name: '', email: '', role: 'staff' as 'staff' | 'admin' | 'owner' | 'accountant', employeeId: '', department: '', password: '', phone: '', permissions: [] as string[], company: '', salaryMode: 'bank' as 'bank' | 'cash', monthlyMethod: '' as '' | 'fixed' | 'days', payType: 'monthly' as PayType, salary: 0 as number | null, joinDate: '', shift: '', anyLocation: false, locations: [] as string[], deviceLock: true, autoAttendance: false };

  // What the admin can allow an accountant to use
  permissionOptions = [
    { key: 'attendance_view', label: 'Attendance overview (view only)' },
    { key: 'attendance_edit', label: 'Attendance: mark leave / absence, half days, accept or reject weekend OT' },
    { key: 'reports', label: 'Reports (view and download)' },
    { key: 'payroll_view', label: 'Payroll (view, download, salary slips)' },
    { key: 'payroll_edit', label: 'Payroll: add or remove extra earnings and deductions' },
    { key: 'salary_summary', label: 'Salary summary' },
    { key: 'leaves', label: 'Leave requests (approve / reject)' },
  ];
  // editing needs viewing: ticking an edit option ticks its view option, and unticking view unticks edit
  togglePerm(list: string[], key: string): string[] {
    const on = list.includes(key);
    let next = on ? list.filter((x) => x !== key) : [...list, key];
    if (!on && key === 'attendance_edit' && !next.includes('attendance_view')) next.push('attendance_view');
    if (!on && key === 'payroll_edit' && !next.includes('payroll_view')) next.push('payroll_view');
    if (on && key === 'attendance_view') next = next.filter((x) => x !== 'attendance_edit');
    if (on && key === 'payroll_view') next = next.filter((x) => x !== 'payroll_edit');
    return next;
  }

  private blank() {
    return {
      name: '', email: '', password: '', employeeId: '', department: '', phone: '',
      role: 'staff' as 'staff' | 'admin' | 'owner' | 'accountant', permissions: [] as string[], company: '', salaryMode: 'bank' as 'bank' | 'cash', payType: 'monthly' as PayType, baseSalary: null as number | null, joinDate: '',
    };
  }
  form = this.blank();

  // Esc closes the popup; the page behind it does not scroll while it is open
  @HostListener('document:keydown.escape')
  onEscape() { if (this.editing()) this.closeEdit(); else if (this.adding()) this.closeAdd(); }
  private lock(on: boolean) { document.body.classList.toggle('modal-open', on); }
  ngOnDestroy() { this.lock(false); }

  openAdd() {
    this.form = this.blank();
    this.addErr.set('');
    this.msg.set('');
    this.adding.set(true);
    this.lock(true);
  }
  closeAdd() { this.adding.set(false); this.lock(false); }
  closeEdit() { this.editing.set(null); this.lock(false); }

  ngOnInit() {
    this.api.payPeriod().subscribe({ next: (p) => (this.payMonth = (p.current as { key?: string }).key || p.current.to.slice(0, 7)), error: () => {} });
    this.api.offSets().subscribe((s) => this.offSets.set(s));
    this.load();
    this.api.shifts().subscribe((s) => this.shifts.set(s));
    this.api.locations().subscribe((l) => this.locations.set(l));
  }
  load() { this.api.staff().subscribe((s) => this.staff.set(s)); }

  showInactive = false;
  shown() { return this.staff().filter((u) => this.showInactive || u.active); }
  countBy(k: 'active' | 'auto') {
    return this.staff().filter((u) => (k === 'active' ? u.active : !!u.autoAttendance)).length;
  }

  shiftLabel(u: StaffMember) {
    if (!u.shift) return 'Default';
    const s = this.shifts().find((x) => x._id === u.shift);
    return s ? `${s.name} (${s.workStart}, ${s.hours} h)` : 'Default';
  }

  placesLabel(u: StaffMember) {
    if (u.anyLocation) return 'Anywhere';
    const names = (u.locations || []).map((id) => this.locations().find((l) => l._id === id)?.name).filter(Boolean);
    return names.length ? names.join(', ') : 'Default';
  }

  add() {
    const { baseSalary, ...rest } = this.form;
    this.api.addStaff({ ...rest, ...(baseSalary !== null ? { baseSalary } : {}) }).subscribe({
      next: () => {
        this.closeAdd();
        this.msg.set('Staff member added. Click Edit on the new person to set their duty time and check-in places.');
        this.load();
      },
      error: (e) => this.addErr.set(e.error?.message || 'Could not add staff member'),
    });
  }

  startEdit(u: StaffMember) {
    this.editMsg.set('');
    this.msg.set('');
    this.editing.set(u);
    this.lock(true);
    this.past = { from: '', salary: null };
    this.e = {
      name: u.name,
      email: u.email,
      role: u.role,
      employeeId: u.employeeId || '',
      department: u.department || '',
      password: '',
      phone: u.phone || '',
      permissions: [...(u.permissions ?? [])],
      company: u.company || '',
      salaryMode: u.salaryMode === 'cash' ? 'cash' : 'bank',
      monthlyMethod: u.monthlyMethod || '',
      offSet: (u as any).offSet || ((u as any).offType ? 'custom' : ''),
      payType: u.payType || 'monthly',
      salary: u.baseSalary ?? 0,
      salaryFrom: this.payMonth,
      joinDate: u.joinDate || '',
      shift: u.shift || '',
      anyLocation: !!u.anyLocation,
      locations: [...(u.locations || [])],
      deviceLock: u.deviceLock !== false,
      autoAttendance: !!u.autoAttendance,
    };
  }

  toggleLocation(id: string) {
    this.e.locations = this.e.locations.includes(id) ? this.e.locations.filter((x) => x !== id) : [...this.e.locations, id];
  }

  saveEdit(u: StaffMember) {
    // saved on its own, and only when changed
    if (this.e.offSet !== 'custom' && this.e.offSet !== ((u as any).offSet || '')) {
      this.api.assignOffSet(u._id, this.e.offSet).subscribe({ next: () => this.load(), error: (err) => this.editMsg.set(err.error?.message || 'Could not set days off') });
    }
    const name = this.e.name.trim();
    const email = this.e.email.trim();
    if (!name) { this.editMsg.set('Name is required'); return; }
    if (!email) { this.editMsg.set('Email is required'); return; }
    if (this.e.password && this.e.password.length < 6) { this.editMsg.set('Password must be at least 6 characters'); return; }
    this.api
      .updateStaff(u._id, {
        name,
        email,
        role: this.e.role,
        // only sent when filled in: empty IDs would clash with each other (unique index)
        ...(this.e.employeeId.trim() ? { employeeId: this.e.employeeId.trim() } : {}),
        department: this.e.department.trim(),
        ...(this.e.password ? { password: this.e.password } : {}),
        payType: this.e.payType,
        phone: this.e.phone.trim(),
        ...(this.e.role === 'accountant' ? { permissions: this.e.permissions } : {}),
        company: this.e.company.trim(),
        salaryMode: this.e.salaryMode,
        monthlyMethod: this.e.monthlyMethod,
        baseSalary: this.e.salary ?? 0,
        salaryFrom: this.e.salaryFrom || this.payMonth,
        joinDate: this.e.joinDate,
        shift: this.e.shift || null,
        deviceLock: this.e.deviceLock,
        autoAttendance: this.e.autoAttendance,
        anyLocation: this.e.anyLocation,
        locations: this.e.anyLocation ? [] : this.e.locations,
      })
      .subscribe({
        next: () => { this.closeEdit(); this.msg.set('Saved'); this.load(); },
        error: (err) => this.editMsg.set(err.error?.message || 'Could not save'),
      });
  }

  // salary history of the person being edited
  past = { from: '', salary: null as number | null };
  addSalary(u: StaffMember) {
    this.api.setSalary(u._id, this.past.from, this.past.salary!).subscribe({
      next: () => { this.past = { from: '', salary: null }; this.refreshEdit(u._id); },
      error: (err) => this.editMsg.set(err.error?.message || 'Could not save'),
    });
  }
  removeSalary(u: StaffMember, from: string) {
    if (!confirm(`Remove the salary from ${from}? Those months will use the salary before it.`)) return;
    this.api.removeSalary(u._id, from).subscribe({
      next: () => this.refreshEdit(u._id),
      error: (err) => this.editMsg.set(err.error?.message || 'Could not remove'),
    });
  }
  private refreshEdit(id: string) {
    this.api.staff().subscribe((list) => {
      const u = list.find((x) => x._id === id);
      if (u) { this.editing.set(u); this.e.salary = u.baseSalary ?? 0; }
      this.load();
    });
  }

  private payMonth = '';

  payLabel(t?: PayType) {
    return t === 'daily' ? 'Rate per day' : t === 'hourly' ? 'Rate per hour' : 'Monthly salary';
  }
  payUnit(t?: PayType) {
    return t === 'daily' ? 'per day' : t === 'hourly' ? 'per hour' : 'per month';
  }

  resetDevice(u: StaffMember) {
    if (!confirm(`Reset the registered phone for ${u.name}? Their next sign-in will register a new phone or browser.`)) return;
    this.api.resetDevice(u._id).subscribe(() => this.load());
  }

  toggle(u: StaffMember) {
    this.api.updateStaff(u._id, { active: !u.active }).subscribe(() => this.load());
  }
}
