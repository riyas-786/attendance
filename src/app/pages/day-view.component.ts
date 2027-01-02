import { Component, Input, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, AttendanceRecord, StaffMember } from '../core/api.service';
import { TimeFormat, todayKey } from '../core/time-format';
import { ClockPipe } from '../core/clock.pipe';

type Point = { lat?: number; lng?: number; siteName?: string; distanceM?: number };
type Session = { in: string; out?: string; inMethod?: string; inLocation?: Point; outLocation?: Point };

// Everyone on one day, with where they checked in and out (read only)
@Component({
    selector: 'app-day-view',
    imports: [FormsModule, ClockPipe],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
    <section class="card">
      <h3>Day view</h3>
      <label>Date <input type="date" [(ngModel)]="date" [max]="today" (change)="load()" /></label>
      @if (error()) { <div class="error">{{ error() }}</div> }
      <table class="plain">
        <thead><tr><th>Staff</th><th>Status</th><th>Check in / out and location</th></tr></thead>
        <tbody>
          @for (u of staff; track u._id) {
            <tr>
              <td><b>{{ u.name }}</b></td>
              <td>{{ status(u._id) }}</td>
              <td>
                @for (s of sessions(u._id); track $index) {
                  <div>{{ s.in | clock: tf.is24() : tf.tz() }}
                    @if (s.inLocation?.lat != null) { <a [href]="map(s.inLocation!)" target="_blank" rel="noopener">{{ place(s.inLocation!) }}</a> }
                    – {{ s.out ? (s.out | clock: tf.is24() : tf.tz()) : 'still in' }}
                    @if (s.outLocation?.lat != null) { <a [href]="map(s.outLocation!)" target="_blank" rel="noopener">{{ place(s.outLocation!) }}</a> }
                    @if (s.inMethod === 'admin') { <span class="muted">added by admin</span> }
                  </div>
                }
              </td>
            </tr>
          }
        </tbody>
      </table>
    </section>
  `
})
export class DayViewComponent implements OnInit {
  @Input() staff: StaffMember[] = [];
  private api = inject(ApiService);
  tf = inject(TimeFormat);
  today = todayKey();
  date = todayKey();
  records = signal<AttendanceRecord[]>([]);
  error = signal('');

  ngOnInit() { this.load(); }

  load() {
    this.error.set('');
    this.records.set([]);
    this.api.allAttendance({ from: this.date, to: this.date }).subscribe({
      next: (r) => this.records.set(r),
      error: (e) => this.error.set(e.error?.message || 'Could not load the day'),
    });
  }

  private find(id: string) { return this.records().find((r) => r.user?._id === id); }
  status(id: string) {
    const r = this.find(id) as unknown as { status: string; halfDay?: boolean; leaveType?: string } | undefined;
    if (!r) return 'No entry';
    const name = r.status === 'leave' ? (r.leaveType === 'unpaid' ? 'Unpaid leave' : 'Paid leave') : r.status[0].toUpperCase() + r.status.slice(1);
    return r.halfDay ? `${name} (half day)` : name;
  }
  sessions(id: string) { return (this.find(id) as unknown as { sessions?: Session[] } | undefined)?.sessions || []; }
  place(p: Point) { return p.siteName ? `${p.siteName}${p.distanceM !== undefined ? ` · ${p.distanceM} m` : ''}` : 'Map'; }
  map(p: Point) { return `https://www.google.com/maps?q=${p.lat},${p.lng}`; }
}
