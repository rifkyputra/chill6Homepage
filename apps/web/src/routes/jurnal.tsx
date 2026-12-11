import { createFileRoute, Link } from "@tanstack/react-router";
import { AccentPicker } from "@/components/accent-picker";
import { ThemeToggle } from "@/components/theme-toggle";
import { useEffect, useState, type FormEvent } from "react";
import { BookOpen, LockKeyhole } from "lucide-react";
import { journalError, journalRequest, JournalApiError, type Me } from "@/lib/journal-api";
import { JournalRoom } from "@/components/journal-room";
import "@/components/journal-room.css";

export const Route = createFileRoute("/jurnal")({
  component: JournalPage,
  head: () => ({ meta: [{ title: "Jurnal · chill6" }, { name: "robots", content: "noindex, nofollow" }, { name: "referrer", content: "no-referrer" }] }),
});
function JournalPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [checking, setChecking] = useState(true);
  const [problem, setProblem] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  // The Lounge requires login and sends guests here with ?next=lounge; go back once signed in (fixed target, no open redirect).
  useEffect(() => {
    if (me && new URLSearchParams(window.location.search).get("next") === "lounge") window.location.replace("/lounge");
  }, [me]);
  useEffect(() => {
    const controller = new AbortController();
    setChecking(true);
    journalRequest<Me>("/v1/me", { signal: controller.signal }).then(setMe).catch(error => {
      if (!controller.signal.aborted && !(error instanceof JournalApiError && error.status === 401)) setProblem(journalError(error));
    }).finally(() => { if (!controller.signal.aborted) setChecking(false); });
    const clear = () => { setMe(null); setProblem("Sesi berakhir. Masuk lagi untuk membuka jurnal."); };
    window.addEventListener("journal:unauthorized", clear);
    return () => { controller.abort(); window.removeEventListener("journal:unauthorized", clear); };
  }, [attempt]);
  useEffect(() => {
    if (!me) return;
    const controller = new AbortController();
    const check = () => {
      if (document.visibilityState === "hidden") return;
      journalRequest<Me>("/v1/me", { signal: controller.signal }).then(profile => {
        if (profile.user.id !== me.user.id) setMe(profile);
      }).catch(error => {
        if (error instanceof JournalApiError && error.status === 401) {
          setMe(null); setProblem("Sesi berakhir. Masuk lagi untuk membuka jurnal.");
        }
      });
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => { controller.abort(); window.removeEventListener("focus", check); document.removeEventListener("visibilitychange", check); };
  }, [me?.user.id]);
  async function logout() {
    if (!window.confirm("Keluar dari jurnal? Perubahan yang belum disimpan akan hilang.")) return;
    setBusy(true); setProblem("");
    try {
      await journalRequest("/api/auth/sign-out", { method: "POST", body: {} });
      setMe(null);
    } catch (error) { setProblem(journalError(error)); }
    finally { setBusy(false); }
  }
  return <section className="j-room" data-palette={me?.preferences.palette || "neutral"}>
    <div className="j-top"><div className="j-brand-row"><Link to="/" className="j-brand" aria-label="Beranda chill6">chill6<span> / </span><span>jurnal</span></Link><ThemeToggle /><AccentPicker /></div>
      {me && <div className="j-actions"><span className="j-muted">@{me.user.username}</span><button className="j-button" disabled={busy} onClick={logout}>Keluar</button></div>}
    </div>
    {problem && <div className="j-problem" role="alert">{problem} <button className="j-button" onClick={() => { setProblem(""); if (!me) setAttempt(value => value + 1); }}>{me ? "Tutup pesan" : "Periksa koneksi"}</button></div>}
    {checking ? <p role="status" className="j-empty">Membuka ruangmu…</p> : me ? <JournalRoom key={me.user.id} me={me} onPreferences={preferences => setMe(current => current ? { ...current, preferences } : null)} /> : <AuthGate onAuthenticated={profile => { setProblem(""); setMe(profile); }} />}
  </section>;
}
function AuthGate({ onAuthenticated }: { onAuthenticated: (me: Me) => void }) {
  const [signup, setSignup] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (signup && password !== confirmation) { setProblem("Ulangi password yang sama."); return; }
    setBusy(true); setProblem("");
    try {
      await journalRequest(`/api/auth/${signup ? "sign-up" : "sign-in"}/username`, { method: "POST", body: { username: username.trim().toLowerCase(), password } });
      const profile = await journalRequest<Me>("/v1/me");
      setPassword(""); setConfirmation(""); onAuthenticated(profile);
    } catch (error) { setProblem(journalError(error)); }
    finally { setBusy(false); }
  }
  return <div className="j-gate">
    <div className="j-intro"><BookOpen size={48} strokeWidth={1.3} /><h2>Hari biasa pun<br />layak disimpan.</h2><p>Tulis untuk diri sendiri, atau isi satu buku bersama orang yang kamu pilih.</p><p className="j-privacy"><LockKeyhole size={18} />Bukan linimasa publik. Draf hanya bisa dibaca penulisnya.</p></div>
    <form className="j-form j-panel" onSubmit={submit}>
      <h2>{signup ? "Buat akun jurnal" : "Masuk ke jurnalmu"}</h2>
      <label>Username<input autoComplete="username" autoCapitalize="none" spellCheck={false} required pattern="[a-zA-Z0-9_]{3,30}" minLength={3} maxLength={30} value={username} onChange={event => setUsername(event.target.value)} /></label>
      {signup && <small>3–30 huruf, angka, atau garis bawah. Username tidak dapat diubah.</small>}
      <label>Password<input type="password" autoComplete={signup ? "new-password" : "current-password"} required minLength={12} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} /></label>
      {signup && <label>Ulangi password<input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={confirmation} onChange={event => setConfirmation(event.target.value)} /></label>}
      <small>12–128 karakter. Simpan di pengelola password; belum tersedia fitur lupa password.</small>
      {problem && <p role="alert" className="j-problem">{problem}</p>}
      <button className="j-button j-primary" disabled={busy}>{busy ? "Menghubungkan…" : signup ? "Buat akun" : "Masuk"}</button>
      <button className="j-button" type="button" disabled={busy} onClick={() => { setSignup(!signup); setProblem(""); setPassword(""); setConfirmation(""); }}>{signup ? "Sudah punya akun? Masuk" : "Belum punya akun? Daftar"}</button>
    </form>
  </div>;
}
