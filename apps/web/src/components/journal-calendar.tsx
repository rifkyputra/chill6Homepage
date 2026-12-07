import { ChevronLeft, ChevronRight } from "lucide-react";
import { calendarRange, datesBetween, dateLabel, periodLabel, shiftPeriod, validDate, type JournalView } from "@/lib/journal-calendar";
import type { CalendarDay, EntrySummary } from "@/lib/journal-api";

const views: { value: JournalView; label: string }[] = [{ value: "day", label: "Hari" }, { value: "week", label: "Minggu" }, { value: "month", label: "Bulan" }, { value: "agenda", label: "Agenda" }];
const weekdays = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

export function CalendarToolbar({ view, date, today, disabled, onView, onDate }: { view: JournalView; date: string; today: string; disabled: boolean; onView: (view: JournalView) => void; onDate: (date: string) => void }) {
  return <div className="j-calendar-toolbar">
    <div className="j-view-switch" role="group" aria-label="Tampilan jurnal">{views.map(item => <button key={item.value} className="j-button" aria-pressed={view === item.value} disabled={disabled} onClick={() => onView(item.value)}>{item.label}</button>)}</div>
    <div className="j-period">
      <div className="j-period-title"><h2>{periodLabel(view, date)}</h2><span className="j-muted">{view === "agenda" ? "Cerita dalam urutan tanggal" : view === "month" ? "Pilih tanggal untuk membuka cerita" : view === "week" ? "Satu minggu, banyak cerita" : "Ruang untuk hari ini"}</span></div>
      <div className="j-period-actions"><button className="j-button j-icon" aria-label="Periode sebelumnya" disabled={disabled || shiftPeriod(view, date, -1) === date} onClick={() => onDate(shiftPeriod(view, date, -1))}><ChevronLeft size={18} /></button><button className="j-button" disabled={disabled} onClick={() => onDate(today)}>Hari ini</button><button className="j-button j-icon" aria-label="Periode berikutnya" disabled={disabled || shiftPeriod(view, date, 1) === date} onClick={() => onDate(shiftPeriod(view, date, 1))}><ChevronRight size={18} /></button><label className="j-date-jump"><span className="j-sr">Pilih tanggal jurnal</span><input type="date" min="0001-01-01" max="9999-12-31" value={date} disabled={disabled} onChange={event => { if (validDate(event.target.value)) onDate(event.target.value); }} /></label></div>
    </div>
  </div>;
}

type GridProps = { view: "week" | "month"; date: string; today: string; days: CalendarDay[] | null; entries: EntrySummary[]; disabled: boolean; onDate: (date: string) => void; onDay: (date: string) => void; onEntry: (id: string) => void };
export function JournalCalendar({ view, date, today, days, entries, disabled, onDate, onDay, onEntry }: GridProps) {
  const range = calendarRange(view, date);
  const dates = datesBetween(range.from, range.to);
  const counts = new Map(days?.map(day => [day.date, day.count]));
  const count = (day: string) => days === null ? null : counts.get(day) ?? 0;
  const accessible = (day: string) => `${dateLabel(day)}, ${count(day) === null ? "jumlah cerita belum tersedia" : `${count(day)} cerita`}${day === today ? ", hari ini" : ""}`;
  if (view === "month") return <div className="j-month" aria-label="Kalender bulanan">
    <div className="j-weekday-names" aria-hidden="true">{weekdays.map(day => <span key={day}>{day}</span>)}</div>
    <div className="j-month-grid">{dates.map(day => <button key={day} className="j-calendar-day" data-outside={day.slice(0, 7) !== date.slice(0, 7)} aria-label={accessible(day)} aria-pressed={day === date} aria-current={day === today ? "date" : undefined} disabled={disabled} onClick={() => onDate(day)}><span className="j-day-number">{Number(day.slice(8))}</span>{day === today && <span className="j-cal-today-label">Hari ini</span>}<small>{count(day) === null ? "…" : count(day) ? <>{count(day)}<span className="j-count-word"> cerita</span></> : <span className="j-no-story">—</span>}</small></button>)}</div>
  </div>;
  return <>
    <div className="j-week-strip" role="group" aria-label="Pilih hari dalam minggu">{dates.map((day, index) => <button key={day} className="j-calendar-day" aria-label={accessible(day)} aria-pressed={day === date} aria-current={day === today ? "date" : undefined} disabled={disabled} onClick={() => onDate(day)}><span>{weekdays[index]}</span><strong>{Number(day.slice(8))}</strong><small>{count(day) === null ? "…" : count(day) || "—"}</small></button>)}</div>
    <div className="j-week-grid" aria-label="Kalender mingguan">{dates.map((day, index) => {
      const previews = entries.filter(entry => entry.entryDate === day).slice(0, 3);
      const total = count(day);
      return <section className="j-week-column" key={day} data-selected={day === date}>
        <button className="j-week-date" aria-label={accessible(day)} aria-current={day === today ? "date" : undefined} aria-pressed={day === date} disabled={disabled} onClick={() => onDate(day)}><span>{weekdays[index]}</span><strong>{Number(day.slice(8))}</strong><small>{total === null ? "…" : `${total} cerita`}</small></button>
        <div className="j-week-stories">{previews.map(entry => <button className="j-week-story" key={entry.id} disabled={disabled} onClick={() => onEntry(entry.id)}><small>{entry.state === "draft" ? "Draf" : "Terbit"}</small><span>{entry.title || "Tanpa judul"}</span></button>)}{total === 0 && <p className="j-muted">Belum ada cerita</p>}{total !== null && total > previews.length && <p className="j-muted">{total - previews.length} cerita lainnya</p>}</div>
        <button className="j-button j-quiet" disabled={disabled} onClick={() => onDay(day)}>Buka hari</button>
      </section>;
    })}</div>
  </>;
}
