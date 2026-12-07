import { useEffect, useRef, useState, type FormEvent } from "react";
import { BookOpen, LockKeyhole, Plus, Users } from "lucide-react";
import { journalRequest, journalError, type Me, type Preferences, type Journal, type Page, type Entry } from "@/lib/journal-api";
import { JournalEditor } from "./journal-editor";
import { JournalSettings } from "./journal-settings";
import { JournalDialog } from "./journal-dialog";
import { BookContents } from "./journal-book-contents";

export function JournalRoom({ me, onPreferences }: { me: Me; onPreferences: (value: Preferences) => void }) {
  const [books, setBooks] = useState<Journal[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<Journal | null>(null);
  const [entry, setEntry] = useState<Entry | null>(null);
  const [busy, setBusy] = useState(true);
  const [problem, setProblem] = useState("");
  const [create, setCreate] = useState(false);
  const [joining, setJoining] = useState(false);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<"personal" | "shared">("personal");
  const [token, setToken] = useState("");
  const [refresh, setRefresh] = useState(0);
  const alive = useRef(true);
  const pendingId = useRef(crypto.randomUUID());
  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    setBusy(true);
    journalRequest<Page<Journal>>("/v1/journals", { signal: controller.signal }).then(page => {
      setBooks(page.items); setCursor(page.nextCursor); setSelected(page.items[0] ?? null);
    }).catch(error => { if (!controller.signal.aborted) setProblem(journalError(error)); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => { alive.current = false; controller.abort(); };
  }, []);
  async function more() {
    if (!cursor || busy) return;
    setBusy(true); setProblem("");
    try {
      const page = await journalRequest<Page<Journal>>(`/v1/journals?cursor=${encodeURIComponent(cursor)}`);
      if (alive.current) { setBooks(current => [...current, ...page.items.filter(book => !current.some(item => item.id === book.id))]); setCursor(page.nextCursor); }
    } catch (error) { if (alive.current) setProblem(journalError(error)); }
    finally { if (alive.current) setBusy(false); }
  }
  function putBook(book: Journal) {
    setBooks(current => [book, ...current.filter(item => item.id !== book.id)]); setSelected(book);
  }
  async function makeBook(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setProblem("");
    try {
      const book = await journalRequest<Journal>("/v1/journals", { method: "POST", body: { id: pendingId.current, title, kind } });
      if (alive.current) { putBook(book); setCreate(false); setTitle(""); pendingId.current = crypto.randomUUID(); }
    } catch (error) { if (alive.current) setProblem(journalError(error)); }
    finally { if (alive.current) setBusy(false); }
  }
  async function join(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setProblem("");
    try {
      const book = await journalRequest<Journal>("/v1/invites/accept", { method: "POST", body: { token: token.trim() } });
      if (alive.current) { putBook(book); setToken(""); setJoining(false); }
    } catch (error) { if (alive.current) setProblem(journalError(error)); }
    finally { if (alive.current) setBusy(false); }
  }
  function removeBook() {
    if (selected) setBooks(current => current.filter(book => book.id !== selected.id));
    setSelected(null); setEntry(null);
  }
  return <>
    {entry && selected && <JournalEditor key={entry.id} entry={entry} userId={me.user.id} shared={selected.kind === "shared"}
      onSaved={() => setRefresh(value => value + 1)} onDeleted={() => { setEntry(null); setRefresh(value => value + 1); }} onClose={() => { setEntry(null); setRefresh(value => value + 1); }} />}
    <div hidden={!!entry}>
    <div className="j-workspace">
      <aside className="j-shelf">
        <div className="j-section-title"><h2>Perpustakaan</h2><BookOpen size={18} /></div>
        <label className="j-mobile-books"><span className="j-sr">Buku aktif</span><select value={selected?.id ?? ""} onChange={event => { setSelected(books.find(book => book.id === event.target.value) ?? null); setProblem(""); }}><option value="" disabled>Pilih buku</option>{books.map(book => <option key={book.id} value={book.id}>{book.title}{book.kind === "shared" ? " · bersama" : ""}</option>)}</select></label>
        <div className="j-books" aria-label="Pilih buku jurnal">{books.map(book => <button key={book.id} className="j-book" aria-pressed={selected?.id === book.id} onClick={() => { setSelected(book); setProblem(""); }}>
          {book.kind === "personal" ? <LockKeyhole size={20} /> : <Users size={20} />}<span><strong>{book.title}</strong><small>{book.kind === "personal" ? "Pribadi · hanya kamu" : "Bersama · anggota saja"}</small></span>
        </button>)}</div>
        {busy && !books.length && <p role="status">Membuka rak buku…</p>}
        {!busy && !books.length && <p className="j-muted">Belum ada buku. Mulai dengan buku pribadimu.</p>}
        {cursor && <button className="j-button" onClick={more} disabled={busy}>Buku berikutnya</button>}
        <div className="j-shelf-actions">
          <button className="j-button j-quiet" onClick={() => { setProblem(""); setCreate(true); }} disabled={busy}><Plus size={18} />Buat buku</button>
          <button className="j-button j-quiet" onClick={() => { setProblem(""); setJoining(true); }} disabled={busy}><Users size={18} />Gabung</button>
          <JournalSettings me={me} onPreferences={onPreferences} />
        </div>
      </aside>
      <div className="j-content">
        {problem && !create && !joining && <p role="alert" className="j-problem">{problem}</p>}
        {selected ? <BookContents key={selected.id} book={selected} userId={me.user.id} active={!entry} refresh={refresh} onEntry={setEntry} onBook={putBook} onGone={removeBook} /> : <div className="j-empty"><BookOpen size={48} strokeWidth={1.2} /><h2>Ceritamu punya tempat.</h2><p>Pilih buku di rak, atau buat buku pertamamu.<br />Tidak perlu menunggu hari yang istimewa.</p></div>}
      </div>
    </div>
    </div>
    {create && <JournalDialog title="Buku baru" busy={busy} onClose={() => setCreate(false)}><form className="j-form" onSubmit={makeBook}>
      <label>Nama buku<input placeholder="Misalnya, Hari-hari kecil" value={title} onChange={event => setTitle(event.target.value)} required maxLength={80} /></label>
      <label>Jenis buku<select value={kind} onChange={event => setKind(event.target.value as typeof kind)}><option value="personal">Pribadi · hanya kamu</option><option value="shared">Bersama · anggota pilihanmu</option></select></label>
      <small>Jenis tidak dapat diubah. Setiap akun memiliki satu buku pribadi.</small>
      {problem && <p role="alert" className="j-problem">{problem}</p>}
      <button className="j-button j-primary" disabled={busy}>Simpan buku</button>
    </form></JournalDialog>}
    {joining && <JournalDialog title="Gabung buku" busy={busy} onClose={() => { setJoining(false); setToken(""); }}><form className="j-form" onSubmit={join}>
      <label>Kode undangan<textarea rows={3} autoComplete="off" spellCheck={false} value={token} onChange={event => setToken(event.target.value)} maxLength={256} required /></label>
      <small>Untuk @{me.user.username}. Kamu akan bisa membaca semua cerita terbit dalam buku ini.</small>
      {problem && <p role="alert" className="j-problem">{problem}</p>}
      <button className="j-button j-primary" disabled={busy}>Gabung buku</button>
    </form></JournalDialog>}
  </>;
}
