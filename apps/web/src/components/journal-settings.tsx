import { useEffect, useRef, useState, type FormEvent } from "react";
import { journalRequest, journalError, type Me, type Preferences, type Journal, type Page, type Member, type Invite } from "@/lib/journal-api";
import { Settings2 } from "lucide-react";
import { JournalDialog } from "./journal-dialog";

export function JournalSettings({ me, onPreferences }: { me: Me; onPreferences: (value: Preferences) => void }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"appearance" | "password">("appearance");
  const [theme, setTheme] = useState(me.preferences.theme);
  const [palette, setPalette] = useState(me.preferences.palette);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function save(event: FormEvent, password = false) {
    event.preventDefault(); if (busy) return;
    if (password && newPassword !== confirmation) { setProblem("Ulangi password baru yang sama."); return; }
    setBusy(true); setProblem(""); setNotice("");
    try {
      if (password) {
        await journalRequest("/api/auth/change-password", { method: "POST", body: { currentPassword, newPassword, revokeOtherSessions: true } });
        if (alive.current) { setCurrentPassword(""); setNewPassword(""); setConfirmation(""); setNotice("Password diganti. Sesi di perangkat lain telah dicabut."); }
      } else {
        const preferences = await journalRequest<Preferences>("/v1/me/preferences", { method: "PATCH", body: { theme, palette } });
        if (alive.current) { onPreferences(preferences); setNotice("Tampilan tersimpan untuk akunmu."); }
      }
    } catch (error) { if (alive.current) setProblem(journalError(error)); }
    finally { if (alive.current) setBusy(false); }
  }
  return <><button className="j-button j-quiet" onClick={() => { setProblem(""); setNotice(""); setOpen(true); }}><Settings2 size={18} />Akun</button>
    {open && <JournalDialog title="Tampilan & akun" busy={busy} onClose={() => { setOpen(false); setCurrentPassword(""); setNewPassword(""); setConfirmation(""); }}>
    <div className="j-tabs"><button className="j-button" aria-pressed={tab === "appearance"} onClick={() => setTab("appearance")}>Tampilan</button><button className="j-button" aria-pressed={tab === "password"} onClick={() => setTab("password")}>Password</button></div>
    {tab === "appearance" ? <form className="j-form" onSubmit={event => save(event)}>
      <label>Tema tampilan<select value={theme} onChange={event => setTheme(event.target.value as Preferences["theme"])}><option value="system">Ikuti perangkat</option><option value="light">Terang</option><option value="dark">Gelap</option></select></label>
      <label>Aksen<select value={palette} onChange={event => setPalette(event.target.value as Preferences["palette"])}><option value="neutral">Chill6</option><option value="rose">Mawar</option><option value="sage">Daun</option></select></label>
      <small>Hanya mengubah tampilanmu, bukan halaman milik anggota lain.</small><button className="j-button" disabled={busy}>Simpan tampilan</button>
    </form> :
    <form className="j-form" onSubmit={event => save(event, true)}>
      <label>Password sekarang<input type="password" autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} minLength={12} maxLength={128} required /></label>
      <label>Password baru<input type="password" autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} minLength={12} maxLength={128} required /></label>
      <label>Ulangi password baru<input type="password" autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)} minLength={12} maxLength={128} required /></label>
      <button className="j-button" disabled={busy}>Ganti password</button>
    </form>}
    {problem && <p className="j-problem" role="alert">{problem}</p>}{notice && <p className="j-notice" role="status">{notice}</p>}
    </JournalDialog>}</>;
}

export function BookSettings({ book, userId, onBook, onGone }: { book: Journal; userId: string; onBook: (book: Journal) => void; onGone: () => void }) {
  const [open, setOpen] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [memberCursor, setMemberCursor] = useState<string | null>(null);
  const [owner, setOwner] = useState<Member | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [inviteCursor, setInviteCursor] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [token, setToken] = useState("");
  const [title, setTitle] = useState(book.title);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!open) { setToken(""); return; }
    const controller = new AbortController();
    setBusy(true); setProblem("");
    const load = async () => {
      const fresh = await journalRequest<Journal>(`/v1/journals/${book.id}`, { signal: controller.signal });
      if (!controller.signal.aborted) { onBook(fresh); setTitle(fresh.title); }
      if (book.kind === "shared") {
        const page = await journalRequest<Page<Member> & { owner: Member }>(`/v1/journals/${book.id}/members`, { signal: controller.signal });
        if (!controller.signal.aborted) { setMembers(page.items); setMemberCursor(page.nextCursor); setOwner(page.owner); }
        if (book.capabilities.canInvite) {
          const invitations = await journalRequest<Page<Invite>>(`/v1/journals/${book.id}/invites`, { signal: controller.signal });
          if (!controller.signal.aborted) { setInvites(invitations.items); setInviteCursor(invitations.nextCursor); }
        }
      }
    };
    load().catch(error => { if (!controller.signal.aborted) setProblem(journalError(error)); }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [open, reload, book.id]);
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setProblem(""); setNotice("");
    try { await action(); }
    catch (error) { if (alive.current) setProblem(journalError(error)); }
    finally { if (alive.current) setBusy(false); }
  }
  async function more(which: "members" | "invites") {
    const cursor = which === "members" ? memberCursor : inviteCursor;
    if (!cursor) return;
    await run(async () => {
      if (which === "members") {
        const page = await journalRequest<Page<Member>>(`/v1/journals/${book.id}/members?cursor=${encodeURIComponent(cursor)}`);
        if (alive.current) { setMembers(current => [...current, ...page.items.filter(item => !current.some(existing => existing.userId === item.userId))]); setMemberCursor(page.nextCursor); }
      } else {
        const page = await journalRequest<Page<Invite>>(`/v1/journals/${book.id}/invites?cursor=${encodeURIComponent(cursor)}`);
        if (alive.current) { setInvites(current => [...current, ...page.items.filter(item => !current.some(existing => existing.id === item.id))]); setInviteCursor(page.nextCursor); }
      }
    });
  }
  return <><button className="j-button j-icon" aria-label="Pengaturan buku" onClick={() => { setNotice(""); setOpen(true); }}><Settings2 size={19} /></button>
    {open && <JournalDialog title={book.kind === "shared" ? "Buku & anggota" : "Pengaturan buku"} busy={busy} onClose={() => setOpen(false)}>
    <div className="j-settings-grid">
      <div>
        {book.capabilities.canRename && <form className="j-form" onSubmit={event => { event.preventDefault(); void run(async () => {
          const updated = await journalRequest<Journal>(`/v1/journals/${book.id}`, { method: "PATCH", revision: book.revision, body: { title } });
          if (alive.current) { onBook(updated); setNotice("Nama buku tersimpan."); }
        }); }}><label>Nama baru buku<input value={title} onChange={event => setTitle(event.target.value)} required maxLength={80} /></label><button className="j-button" disabled={busy}>Ganti nama buku</button></form>}
        {book.capabilities.canInvite && <form className="j-form j-separated" onSubmit={event => { event.preventDefault(); void run(async () => {
          const invitation = await journalRequest<{ id: string; token: string; expiresAt: number }>(`/v1/journals/${book.id}/invites`, { method: "POST", body: { username: username.trim().toLowerCase() } });
          if (alive.current) { setToken(invitation.token); setInvites(current => [{ id: invitation.id, username: username.trim().toLowerCase(), expiresAt: invitation.expiresAt }, ...current]); setNotice("Kode dibuat. Salin sebelum menutup pengaturan."); }
        }); }}><label>Username yang diundang<input autoComplete="off" autoCapitalize="none" spellCheck={false} value={username} onChange={event => setUsername(event.target.value)} pattern="[a-zA-Z0-9_]{3,30}" required /></label><small>Akun harus sudah terdaftar. Anggota baru dapat membaca seluruh cerita terbit, tidak termasuk draf.</small><button className="j-button" disabled={busy}>Buat undangan</button></form>}
        {token && <div className="j-form j-inset"><label>Kode undangan sekali pakai<textarea readOnly value={token} rows={3} onFocus={event => event.target.select()} /></label><small>Berlaku 7 hari, hanya untuk username tujuan. Kirim kode ini secara pribadi.</small><button className="j-button" onClick={() => { navigator.clipboard.writeText(token).then(() => setNotice("Kode disalin.")).catch(() => setProblem("Pilih lalu salin kode secara manual.")); }}>Salin kode</button></div>}
      </div>
      <div>
        {book.kind === "shared" && <><h3>Anggota buku</h3>{owner && <p className="j-muted">{owner.name} · pemilik</p>}
          <ul className="j-people">{members.map(member => <li key={member.userId}><span>{member.name}{member.userId === userId ? " (kamu)" : ""}</span>{book.capabilities.canRemoveMembers && <button className="j-button j-danger" disabled={busy} onClick={() => {
            if (!window.confirm(`Keluarkan ${member.name}? Aksesnya dicabut, tetapi cerita terbitnya tetap berada di buku.`)) return;
            void run(async () => { await journalRequest(`/v1/journals/${book.id}/members/${member.userId}`, { method: "DELETE" }); if (alive.current) setMembers(current => current.filter(item => item.userId !== member.userId)); });
          }}>Keluarkan</button>}</li>)}</ul>
          {!members.length && !busy && <p className="j-muted">Belum ada anggota lain.</p>}{memberCursor && <button className="j-button" disabled={busy} onClick={() => more("members")}>Anggota berikutnya</button>}
        </>}
        {book.capabilities.canInvite && <div className="j-separated"><h3>Undangan aktif</h3><ul className="j-people">{invites.map(invite => <li key={invite.id}><span>@{invite.username}<small>Berlaku sampai {new Date(invite.expiresAt).toLocaleDateString("id-ID")}</small></span><button className="j-button" disabled={busy} onClick={() => { void run(async () => {
          await journalRequest(`/v1/journals/${book.id}/invites/${invite.id}`, { method: "DELETE" }); if (alive.current) { setInvites(current => current.filter(item => item.id !== invite.id)); setToken(""); }
        }); }}>Cabut undangan</button></li>)}</ul>{!invites.length && !busy && <p className="j-muted">Tidak ada undangan aktif.</p>}{inviteCursor && <button className="j-button" disabled={busy} onClick={() => more("invites")}>Undangan berikutnya</button>}</div>}
      </div>
      <div className="j-actions">
        {book.capabilities.canLeave && <button className="j-button j-danger" disabled={busy} onClick={() => {
          if (!window.confirm("Keluar dari buku? Kamu kehilangan akses, termasuk drafmu. Cerita terbitmu tetap tersedia bagi anggota.")) return;
          void run(async () => { await journalRequest(`/v1/journals/${book.id}/members/${userId}`, { method: "DELETE" }); if (alive.current) onGone(); });
        }}>Tinggalkan buku</button>}
        {book.capabilities.canDelete && <button className="j-button j-danger" disabled={busy} onClick={() => {
          if (!window.confirm(`Hapus buku “${book.title}” beserta seluruh cerita dan foto? Tindakan ini tidak dapat dibatalkan.`)) return;
          void run(async () => { await journalRequest(`/v1/journals/${book.id}`, { method: "DELETE", revision: book.revision }); if (alive.current) onGone(); });
        }}>Hapus buku</button>}
      </div>
    </div>
    {busy && <p role="status">Memproses pengaturan…</p>}{problem && <div className="j-problem" role="alert">{problem}<button className="j-button" onClick={() => setReload(value => value + 1)}>Muat pengaturan terbaru</button></div>}{notice && <p role="status" className="j-notice">{notice}</p>}
    </JournalDialog>}</>;
}
