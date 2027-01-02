import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, OffSet } from '../core/api.service';

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

@Component({
    selector: 'app-off-sets',
    imports: [FormsModule],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
    <section class="card">
      <h3>Days-off sets</h3>
      <p class="muted">Create sets here, then choose one for each person on the Staff page.</p>
      <div class="filters">
        <label>Name <input [(ngModel)]="form.name" /></label>
        <label>Type <select [(ngModel)]="form.offType"><option value="weekly">Weekly day off</option><option value="monthly">Offs per month</option></select></label>
        @if (form.offType === 'weekly') {
          <div>Off days (choose one or more)
            <div style="display:flex;flex-wrap:wrap;gap:6px">
              @for (d of days; track d; let i = $index) { <button class="btn small" type="button" [class.primary]="form.weeklyOffs.includes(i)" [attr.aria-pressed]="form.weeklyOffs.includes(i)" (click)="toggle(i)">{{ d }}</button> }
            </div>
          </div>
        } @else {
          <label>Offs per month <input type="number" min="0" max="15" [(ngModel)]="form.monthlyOffs" /></label>
        }
        <button class="btn primary" type="button" [disabled]="!form.name.trim() || (form.offType === 'weekly' && !form.weeklyOffs.length)" (click)="add()">Add set</button>
      </div>
      <p>{{ msg() }}</p>
      @for (s of sets(); track s._id) {
        <p><b>{{ s.name }}</b>: {{ s.offType === 'weekly' ? names(s) + ' off' : s.monthlyOffs + ' off(s) a month' }}
          <button class="btn small" type="button" (click)="remove(s)">Delete</button></p>
      }
    </section>
  `
})
export class OffSetsComponent {
  private api = inject(ApiService);
  days = DAY_NAMES;
  sets = signal<OffSet[]>([]);
  msg = signal('');
  form = { name: '', offType: 'weekly' as 'weekly' | 'monthly', weeklyOffs: [0] as number[], monthlyOffs: 1 };

  constructor() { this.load(); }
  load() { this.api.offSets().subscribe((s) => this.sets.set(s)); }

  toggle(i: number) {
    const d = this.form.weeklyOffs;
    this.form.weeklyOffs = d.includes(i) ? d.filter((x) => x !== i) : [...d, i].sort();
  }
  names(s: OffSet) { return (s.weeklyOffs || []).map((i) => DAY_NAMES[i]).join(', '); }

  add() {
    this.api.addOffSet(this.form).subscribe({
      next: () => { this.form.name = ''; this.msg.set('Added'); this.load(); },
      error: (e) => this.msg.set(e.error?.message || 'Could not add'),
    });
  }

  remove(s: OffSet) {
    this.api.deleteOffSet(s._id).subscribe({
      next: () => { this.msg.set('Deleted'); this.load(); },
      error: (e) => this.msg.set(e.error?.message || 'Could not delete'),
    });
  }
}
