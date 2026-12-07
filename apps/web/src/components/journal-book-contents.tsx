import { useEffect, useRef, useState } from "react";
import { Plus, Search, ArrowUpRight } from "lucide-react";
import { journalRequest, journalError, localJournalDate, JournalApiError, type Journal, type Entry, type EntrySummary, type Page, type CalendarDay } from "@/lib/journal-api";
import { calendarRange, dateLabel, type JournalView } from "@/lib/journal-calendar";
import { BookSettings } from "./journal-settings";
import { CalendarToolbar, JournalCalendar } from "./journal-calendar";
import "./journal-calendar.css";

type Props = { book: Journal; userId: string; active: boolean; refresh: number; onEntry: (entry: Entry) => void; onBook: (book: Journal) => void; onGone: () => void };
type ListState = { key: string; items: EntrySummary[]; cursor: string | null; pending: boolean; error: string };
type SummaryState = { key: string; days: CalendarDay[] | null; error: string };

export function BookContents({ book, userId, active, refresh, onEntry, onBook, onGone }: Props) {
  const [view, setView] = useState<JournalView>("agenda");
  const [date, setDate] = useState(localJournalDate);
  const [today, setToday] = useState(localJournalDate);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [version, setVersion] = useState(0);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState("");
  const [list, setList] = useState<ListState>({ key: "", items: [], cursor: null, pending: true, error: "" });
  const [summary, setSummary] = useState<SummaryState>({ key: "", days: null, error: "" });
  const alive = useRef(true);
  const openLock = useRef(false);
  const listRequest = useRef<AbortController | null>(null);
  const creation = useRef<{ id: string; date: string } | null>(null);
  const range = calendarRange(view, date);
  const listRange = view === "month" ? { from: date, to: date } : range;
  const listKey = JSON.stringify([book.id, listRange.from, listRange.to, search, refresh, version]);
  const summaryKey = JSON.stringify([book.id, range.from, range.to, search, refresh, version]);
  const currentKey = useRef(listKey);
  currentKey.current = listKey;
  const entries = list.key === listKey ? list.items : [];
  const cursor = list.key === listKey ? list.cursor : null;
  const pending = list.key !== listKey || list.pending;
  const listError = list.key === listKey ? list.error : "";
  const days = summary.key === summaryKey ? summary.days : null;
  const summaryError = summary.key === summaryKey ? summary.error : "";
  const total = days?.reduce((sum, day) => sum + day.count, 0);
  const dayCount = days === null ? null : days.find(day => day.date === date)?.count ?? 0;

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!active) return;
    const check = () => { if (document.visibilityState !== "hidden") { setToday(localJournalDate()); setVersion(value => value + 1); } };
    const midnight = window.setInterval(() => setToday(localJournalDate()), 60000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(midnight); window.removeEventListener("focus", check); document.removeEventListener("visibilitychange", check); };
  }, [active]);

  async function fetchEntries(signal: AbortSignal, next?: string) {
    const body = { ...listRange, limit: 50, ...(next && { cursor: next }) };
    return search ? journalRequest<Page<EntrySummary>>(`/v1/journals/${book.id}/entries/search`, { method: "POST", body: { ...body, query: search }, signal })
      : journalRequest<Page<EntrySummary>>(`/v1/journals/${book.id}/entries?${new URLSearchParams({ ...listRange, limit: "50", ...(next && { cursor: next }) })}`, { signal });
  }
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    listRequest.current = controller;
    setList({ key: listKey, items: [], cursor: null, pending: true, error: "" });
    fetchEntries(controller.signal).then(page => {
      if (!controller.signal.aborted) setList({ key: listKey, items: page.items, cursor: page.nextCursor, pending: false, error: "" });
    }).catch(error => {
      if (controller.signal.aborted) return;
      setList({ key: listKey, items: [], cursor: null, pending: false, error: journalError(error) });
      if (error instanceof JournalApiError && error.status === 404) onGone();
    });
    return () => controller.abort();
  }, [listKey, active]);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    setSummary({ key: summaryKey, days: null, error: "" });
    journalRequest<{ days: CalendarDay[] }>(`/v1/journals/${book.id}/entries/calendar`, { method: "POST", body: { ...range, ...(search && { query: search }) }, signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setSummary({ key: summaryKey, days: value.days, error: "" });
    }).catch(error => {
      if (controller.signal.aborted) return;
      setSummary({ key: summaryKey, days: null, error: journalError(error) });
      if (error instanceof JournalApiError && error.status === 404) onGone();
    });
    return () => controller.abort();
  }, [summaryKey, active]);
  async function more() {
    const controller = listRequest.current;
    if (!cursor || pending || !controller || controller.signal.aborted) return;
    setList(current => ({ ...current, pending: true, error: "" }));
    try {
      const page = await fetchEntries(controller.signal, cursor);
      if (!controller.signal.aborted && currentKey.current === listKey) setList(current => ({ key: listKey, items: [...current.items, ...page.items.filter(item => !current.items.some(existing => existing.id === item.id))], cursor: page.nextCursor, pending: false, error: "" }));
    } catch (error) {
      if (!controller.signal.aborted && currentKey.current === listKey) { setList(current => ({ ...current, pending: false, error: journalError(error) })); if (error instanceof JournalApiError && error.status === 404) onGone(); }
    }
  }
  async function open(id?: string) {
    if (openLock.current) return;
    openLock.current = true; setOpening(true); setOpenError("");
    if (!id && creation.current?.date !== date) creation.current = { id: crypto.randomUUID(), date };
    try {
      const entry = id ? await journalRequest<Entry>(`/v1/entries/${id}`) : await journalRequest<Entry>(`/v1/journals/${book.id}/entries`, { method: "POST", body: { id: creation.current!.id, title: "", entryDate: date, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, document: { schemaVersion: 1, style: { paper: "plain", font: "sans" }, blocks: [{ type: "paragraph", text: "" }] } } });
      if (alive.current) { if (!id) creation.current = null; onEntry(entry); }
    } catch (error) { if (alive.current) setOpenError(journalError(error)); }
    finally { if (alive.current) { openLock.current = false; setOpening(false); } }
  }
  function chooseDate(value: string) { setDate(value); setOpenError(""); }
  const displayed = view === "week" ? entries.filter(entry => entry.entryDate === date) : entries;
  const grouped: Record<string, EntrySummary[]> = {};
  for (const item of displayed) (grouped[item.entryDate] ??= []).push(item);
  const listIncomplete = view === "week" && (dayCount === null ? cursor !== null : dayCount > displayed.length);

  return <>
    <div className="j-book-top"><div><p className="j-kicker">{book.kind === "personal" ? "Ruang pribadi" : "Buku bersama"}</p><h1>{book.title}</h1><p className="j-muted">{book.kind === "shared" ? "Cerita untuk orang-orang pilihanmu. Draf tetap pribadi." : "Hari-harimu, dalam kata-katamu sendiri."}</p></div><button className="j-button j-primary" disabled={opening} onClick={() => void open()}><Plus size={18} />Tulis cerita</button></div>
    <CalendarToolbar view={view} date={date} today={today} disabled={opening} onView={setView} onDate={chooseDate} />
    <div className="j-list-tools"><form className="j-search" onSubmit={event => { event.preventDefault(); setSearch(query.trim()); }}><div className="j-search-line"><label><span className="j-sr">Cari cerita</span><input type="search" maxLength={100} value={query} disabled={opening} onChange={event => setQuery(event.target.value)} placeholder="Cari dalam periode ini…" /></label><button className="j-button j-icon" aria-label="Cari" disabled={opening}><Search size={18} /></button></div></form><BookSettings book={book} userId={userId} onBook={onBook} onGone={onGone} /></div>
    {search && <div className="j-filter-note"><span>Hasil untuk “{search}”</span><button className="j-button j-quiet" onClick={() => { setQuery(""); setSearch(""); }}>Reset pencarian</button></div>}
    {openError && <p className="j-problem" role="alert">{openError}</p>}
    {summaryError && <div className="j-problem" role="alert">Jumlah cerita belum tersedia. {summaryError}<button className="j-button" onClick={() => setVersion(value => value + 1)}>Coba lagi</button></div>}
    {(view === "month" || view === "week") && <JournalCalendar view={view} date={date} today={today} days={days} entries={entries} disabled={opening} onDate={chooseDate} onDay={value => { setDate(value); setView("day"); }} onEntry={id => void open(id)} />}
    <div className={view === "week" ? "j-week-detail" : "j-period-list"}>
      <div className="j-list-caption"><h2>{view === "agenda" ? "Catatan bulan ini" : dateLabel(date)}</h2><span className="j-muted">{view === "agenda" ? total === undefined ? "…" : `${total} cerita` : dayCount === null ? "…" : `${dayCount} cerita`}</span></div>
      {!pending && !listError && !displayed.length && !listIncomplete && <div className="j-empty"><h3>{search ? "Belum ada yang cocok." : "Belum ada cerita."}</h3><p>{search ? "Coba kata lain atau pindah periode." : "Pilih tanggal, lalu tulis hal yang ingin kamu ingat."}</p>{!search && <button className="j-button" disabled={opening} onClick={() => void open()}>Tulis untuk {dateLabel(date)}</button>}</div>}
      {Object.entries(grouped).map(([day, items]) => <section className="j-date-group" key={day}>
        {view === "agenda" && <h3 className="j-group-date"><time dateTime={day}>{dateLabel(day)}</time></h3>}
        <div className="j-timeline">{items.map(item => <button key={item.id} className="j-story" disabled={opening} onClick={() => void open(item.id)}><time className="j-story-date" dateTime={item.entryDate}><strong>{Number(item.entryDate.slice(8))}</strong><span>{item.entryDate.slice(0, 7)}</span></time><div className="j-story-copy"><div className="j-story-meta"><span className="j-state">{item.state === "draft" ? "Draf" : book.kind === "shared" ? "Terbit" : "Pribadi"}</span>{book.kind === "shared" && <small>{item.authorId === userId ? "Olehmu" : item.author.name}</small>}</div><h3>{item.title || "Tanpa judul"}</h3><p>{item.excerpt || "Belum ada tulisan."}</p></div><ArrowUpRight className="j-story-arrow" size={20} /></button>)}</div>
      </section>)}
      {listIncomplete && <button className="j-button" disabled={opening} onClick={() => setView("day")}>{dayCount === null ? "Buka semua cerita hari ini" : `Lihat semua ${dayCount} cerita hari ini`}</button>}
    </div>
    {pending && <p role="status" className="j-calendar-status">Membuka cerita…</p>}
    {listError && <div className="j-problem" role="alert">{listError}<button className="j-button" onClick={() => { if (cursor) void more(); else setVersion(value => value + 1); }}>Coba lagi</button></div>}
    {cursor && <div className="j-more-stories"><span className="j-muted">{entries.length} cerita dimuat{total !== undefined && view !== "month" ? ` dari ${total}` : ""}.</span><button className="j-button" disabled={pending || opening} onClick={() => void more()}>Muat cerita berikutnya</button></div>}
  </>;
}
