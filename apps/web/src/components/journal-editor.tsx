import { useBlocker } from "@tanstack/react-router";
import { ArrowDown, ArrowLeft, ArrowUp, Flower2, Heart, ImagePlus, Plus, Send, Sparkles, Star, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { JournalApiError, journalError, journalMediaUrl, journalRequest } from "../lib/journal-api";
import type { Block, EditableEntry, Entry, JournalDocument } from "../lib/journal-api";
import { compress } from "../lib/compress";
import "./journal-editor.css";
import { JournalDialog } from "./journal-dialog";

type Props = { entry: Entry; userId: string; shared: boolean; onSaved: (entry: Entry) => void; onDeleted: () => void; onClose: () => void };
type InsertType = "paragraph" | "heading" | "quote" | "divider" | "sticker";
const stickers = { heart: Heart, star: Star, flower: Flower2, sparkle: Sparkles };
const stickerNames = { heart: "Hati", star: "Bintang", flower: "Bunga", sparkle: "Kilau" };
const blockNames = { paragraph: "Paragraf", heading: "Subjudul", quote: "Kutipan", image: "Foto", divider: "Pemisah", sticker: "Stiker" };
const editable = ({ title, entryDate, timezone, document }: Entry): EditableEntry => ({ title, entryDate, timezone, document });
const points = (text: string) => Array.from(text).length;
const textCount = (document: JournalDocument) => document.blocks.reduce((total, block) => total + points("text" in block ? block.text : block.type === "image" ? block.caption : ""), 0);

function validate(value: EditableEntry, published: boolean): string | null {
  if (points(value.title) > 160) return "Judul maksimal 160 karakter. Tulisanmu tetap ada; pendekkan judul sebelum menyimpan.";
  const date = new Date(`${value.entryDate}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.entryDate) || value.entryDate.startsWith("0000") || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value.entryDate) return "Pilih tanggal yang valid.";
  try {
    if (!value.timezone || value.timezone.length > 100 || /^[+-]/.test(value.timezone)) throw new Error();
    new Intl.DateTimeFormat("id", { timeZone: value.timezone });
  } catch { return "Gunakan zona waktu IANA, misalnya Asia/Jakarta."; }
  if (value.document.blocks.length > 200) return "Maksimal 200 bagian dalam satu tulisan.";
  if (textCount(value.document) > 50_000) return "Isi dan keterangan foto maksimal 50.000 karakter. Pendekkan tulisan sebelum menyimpan.";
  const images = value.document.blocks.filter((block) => block.type === "image");
  if (images.length > 20 || new Set(images.map((block) => block.assetId)).size !== images.length) return "Maksimal 20 foto berbeda dalam satu tulisan.";
  if (images.some((block) => points(block.caption) > 500)) return "Keterangan setiap foto maksimal 500 karakter.";
  if (new TextEncoder().encode(JSON.stringify(value.document)).byteLength > 256 * 1024) return "Ukuran dokumen melebihi 256 KiB. Kurangi isi sebelum menyimpan.";
  if (new TextEncoder().encode(JSON.stringify(value)).byteLength > 300 * 1024) return "Ukuran tulisan melebihi batas pengiriman 300 KiB.";
  if (published && (!value.title.trim() || !value.document.blocks.some((block) => block.type === "image" || ("text" in block && block.text.trim())))) return "Tulisan terbit harus memiliki judul dan isi teks atau foto.";
  return null;
}

function DocumentView({ value, onImageError }: { value: EditableEntry; onImageError: () => void }) {
  return <article className={`j-sheet j-paper-${value.document.style.paper} j-font-${value.document.style.font}`}>
    <p className="j-sheet-date">{value.entryDate} · {value.timezone}</p>
    <h2 className="j-title-view">{value.title || "Tanpa judul"}</h2>
    {value.document.blocks.length === 0 && <p className="j-empty">Belum ada isi.</p>}
    {value.document.blocks.map((block, index) => {
      switch (block.type) {
        case "paragraph": return <p className="j-prose" key={index}>{block.text}</p>;
        case "heading": { const Tag = block.level === 1 ? "h2" : block.level === 2 ? "h3" : "h4"; return <Tag className={`j-section-title j-level-${block.level}`} key={index}>{block.text}</Tag>; }
        case "quote": return <blockquote className="j-quote" key={index}>{block.text}</blockquote>;
        case "divider": return <hr className="j-rule" key={index} />;
        case "image": return <figure className="j-photo" key={index}><img src={journalMediaUrl(block.assetId)} crossOrigin="use-credentials" referrerPolicy="no-referrer" alt={block.caption || "Foto dalam jurnal"} onError={onImageError} /><figcaption>{block.caption}</figcaption></figure>;
        case "sticker": { const Icon = stickers[block.stickerId]; return <div className="j-sticker" key={index} role="img" aria-label={`Stiker ${stickerNames[block.stickerId].toLowerCase()}`}><Icon aria-hidden="true" size={40} /></div>; }
      }
    })}
  </article>;
}

export function JournalEditor({ entry, userId, shared, onSaved, onDeleted, onClose }: Props) {
  const [saved, setSaved] = useState(entry);
  const [buffer, setBuffer] = useState<EditableEntry>(() => editable(entry));
  const [latest, setLatest] = useState<Entry | null>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [hidden, setHidden] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [insertType, setInsertType] = useState<InsertType>("paragraph");
  const [insertAt, setInsertAt] = useState(entry.document.blocks.length);
  const [preview, setPreview] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [keys, setKeys] = useState(() => entry.document.blocks.map(() => crypto.randomUUID()));
  const id = useId();
  const active = useRef(true);
  const lock = useRef(false);
  const request = useRef<AbortController | null>(null);
  const probes = useRef(new Set<AbortController>());
  const unsavedAssets = useRef(new Set<string>());
  const accessLost = useRef(false);
  const isAuthor = entry.authorId === userId;
  const dirty = JSON.stringify(buffer) !== JSON.stringify(editable(saved));
  const guard = useRef(false);
  guard.current = !hidden && (dirty || !!pendingFile || !!busy);

  useBlocker({
    shouldBlockFn: () => guard.current && !window.confirm("Ada perubahan yang belum disimpan atau proses yang belum selesai. Tinggalkan tulisan ini?"),
    enableBeforeUnload: () => guard.current,
  });

  // No local copies or object URLs: private images use the authenticated endpoint.
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      request.current?.abort();
      for (const controller of probes.current) controller.abort();
      for (const asset of unsavedAssets.current) {
        void journalRequest(`/v1/media/${asset}`, { method: "DELETE" }).catch(() => {});
      }
      unsavedAssets.current.clear();
    };
  }, []);

  function hidePrivate() {
    accessLost.current = true;
    request.current?.abort();
    for (const controller of probes.current) controller.abort();
    setHidden(true);
    setPendingFile(null);
    setLatest(null);
    setBuffer({ title: "", entryDate: "", timezone: "", document: { schemaVersion: 1, style: { paper: "plain", font: "sans" }, blocks: [] } });
    setSaved((value) => ({ ...value, title: "", document: { ...value.document, blocks: [] } }));
    setError("Tulisan ini sudah tidak tersedia atau aksesmu dicabut. Isi disembunyikan untuk menjaga privasi.");
  }

  // Recheck access when returning to the tab; never replace a local buffer here.
  useEffect(() => {
    const check = async () => {
      if (document.visibilityState !== "visible" || accessLost.current) return;
      const controller = new AbortController();
      probes.current.add(controller);
      try { await journalRequest<Entry>(`/v1/entries/${entry.id}`, { signal: controller.signal }); }
      catch (failure) {
        if (active.current && !controller.signal.aborted && failure instanceof JournalApiError && (failure.status === 403 || failure.status === 404 || failure.status === 401)) hidePrivate();
      } finally { probes.current.delete(controller); }
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => { window.removeEventListener("focus", check); document.removeEventListener("visibilitychange", check); };
  }, [entry.id]);

  function start(label: string): AbortController | null {
    if (lock.current || accessLost.current || !active.current) return null;
    lock.current = true;
    const controller = new AbortController();
    request.current = controller;
    setBusy(label);
    setError("");
    setNotice("");
    return controller;
  }
  function finish(controller: AbortController) {
    if (request.current !== controller) return;
    request.current = null;
    lock.current = false;
    if (active.current) setBusy(null);
  }
  const live = (controller: AbortController) => active.current && !controller.signal.aborted && !accessLost.current;

  async function handleFailure(failure: unknown, controller: AbortController) {
    if (!live(controller)) return;
    if (failure instanceof JournalApiError && (failure.status === 403 || failure.status === 404 || failure.status === 401)) { hidePrivate(); return; }
    setError(journalError(failure));
    if (failure instanceof JournalApiError && failure.status === 412) {
      setConflict(true);
      try {
        const value = await journalRequest<Entry>(`/v1/entries/${entry.id}`, { signal: controller.signal });
        if (live(controller)) setLatest(value);
      } catch (nextFailure) {
        if (!live(controller)) return;
        if (nextFailure instanceof JournalApiError && (nextFailure.status === 403 || nextFailure.status === 404 || nextFailure.status === 401)) hidePrivate();
        else setError("Versi terbaru belum bisa diambil. Tulisanmu tetap ada. Coba ambil versi terbaru lagi.");
      }
    }
  }

  function accept(value: Entry) {
    setSaved(value);
    setBuffer(editable(value));
    setConflict(false);
    setLatest(null);
    for (const block of value.document.blocks) if (block.type === "image") unsavedAssets.current.delete(block.assetId);
    onSaved(value);
  }

  async function mutate(action: "publish" | "delete") {
    if (!isAuthor || lock.current || accessLost.current || conflict) return;
    if (action === "publish") {
      if (pendingFile) { setError("Selesaikan atau batalkan foto yang belum terkirim sebelum menerbitkan."); return; }
      const problem = validate(buffer, true);
      if (problem) { setError(problem); return; }
    }
    if (action === "delete" && !window.confirm(shared ? "Hapus tulisan ini beserta fotonya? Tulisan akan hilang untuk semua anggota buku. Tindakan ini tidak dapat dibatalkan." : "Hapus tulisan ini beserta fotonya? Tindakan ini tidak dapat dibatalkan.")) return;
    const controller = start(action === "publish" ? "Menerbitkan tulisan…" : "Menghapus tulisan…");
    if (!controller) return;
    let draftSent = false;
    try {
      if (action === "delete") {
        await journalRequest(`/v1/entries/${entry.id}`, { method: "DELETE", revision: saved.revision, signal: controller.signal });
        if (live(controller)) { guard.current = false; onDeleted(); }
        return;
      }
      let value = saved;
      if (dirty) {
        value = await journalRequest<Entry>(`/v1/entries/${entry.id}`, { method: "PUT", body: buffer, revision: value.revision, signal: controller.signal });
        if (!live(controller)) return;
        accept(value);
      }
      if (value.state === "draft") {
        draftSent = true;
        value = await journalRequest<Entry>(`/v1/entries/${entry.id}/publish`, { method: "POST", revision: value.revision, signal: controller.signal });
        if (!live(controller)) return;
        accept(value);
      }
      setNotice(saved.state === "draft" ? "Tulisan sudah terbit." : "Perubahan sudah terbit.");
    } catch (failure) {
      await handleFailure(failure, controller);
      if (draftSent && live(controller)) setNotice("Isi sudah tersimpan, tetapi penerbitan belum terkonfirmasi. Periksa pesan kesalahan sebelum mencoba lagi.");
    }
    finally { finish(controller); }
  }

  async function fetchLatest() {
    const controller = start("Mengambil versi terbaru…");
    if (!controller) return;
    try {
      const value = await journalRequest<Entry>(`/v1/entries/${entry.id}`, { signal: controller.signal });
      if (live(controller)) { setLatest(value); setNotice("Versi terbaru tersedia untuk dibandingkan. Tulisan lokal belum diubah."); }
    } catch (failure) { await handleFailure(failure, controller); }
    finally { finish(controller); }
  }

  function discard() {
    if (!latest || lock.current || !window.confirm("Buang seluruh perubahan lokal dan gunakan versi terbaru? Perubahan yang belum disimpan tidak dapat dikembalikan.")) return;
    for (const asset of unsavedAssets.current) void journalRequest(`/v1/media/${asset}`, { method: "DELETE" }).catch(() => {});
    unsavedAssets.current.clear();
    setPendingFile(null);
    setKeys(latest.document.blocks.map(() => crypto.randomUUID()));
    setInsertAt(latest.document.blocks.length);
    accept(latest);
    setError("");
    setNotice("Versi terbaru sudah dibuka.");
  }

  function updateBlock(index: number, block: Block) {
    setBuffer((value) => ({ ...value, document: { ...value.document, blocks: value.document.blocks.map((old, position) => position === index ? block : old) } }));
  }
  function insert(block: Block, position: number) {
    const at = Math.min(position, buffer.document.blocks.length);
    setBuffer((value) => ({ ...value, document: { ...value.document, blocks: [...value.document.blocks.slice(0, at), block, ...value.document.blocks.slice(at)] } }));
    setKeys((value) => [...value.slice(0, at), crypto.randomUUID(), ...value.slice(at)]);
    setInsertAt(at + 1);
  }
  function insertText() {
    if (lock.current || buffer.document.blocks.length >= 200) return;
    const block: Block = insertType === "heading" ? { type: "heading", level: 2, text: "" } : insertType === "sticker" ? { type: "sticker", stickerId: "heart" } : insertType === "divider" ? { type: "divider" } : { type: insertType, text: "" };
    insert(block, insertAt);
  }
  function remove(index: number) {
    const block = buffer.document.blocks[index];
    if (("text" in block && block.text.trim()) || block.type === "image") {
      if (!window.confirm("Hapus bagian ini dari tulisan? Perubahan baru berlaku setelah diterbitkan.")) return;
    }
    setBuffer((value) => ({ ...value, document: { ...value.document, blocks: value.document.blocks.filter((_, position) => index !== position) } }));
    setKeys((value) => value.filter((_, position) => index !== position));
    setInsertAt(Math.min(insertAt, buffer.document.blocks.length - 1));
  }
  function move(index: number, direction: -1 | 1) {
    const blocks = [...buffer.document.blocks];
    [blocks[index], blocks[index + direction]] = [blocks[index + direction], blocks[index]];
    setBuffer({ ...buffer, document: { ...buffer.document, blocks } });
    setKeys((value) => { const next = [...value]; [next[index], next[index + direction]] = [next[index + direction], next[index]]; return next; });
  }

  async function upload(file: File) {
    if (lock.current || !isAuthor || accessLost.current) return;
    if (!file.type.startsWith("image/")) { setError("Pilih file foto. Video tidak didukung di jurnal."); return; }
    if (buffer.document.blocks.length >= 200 || buffer.document.blocks.filter((block) => block.type === "image").length >= 20) { setError("Batas 200 bagian atau 20 foto tercapai. Hapus bagian yang tidak diperlukan terlebih dahulu."); return; }
    setPendingFile(file);
    const controller = start("Menyiapkan foto…");
    if (!controller) return;
    let asset: string | null = null;
    let inserted = false;
    try {
      if (!live(controller)) return;
      const result = await compress(file, () => {});
      if (!live(controller)) return;
      if (result.kind !== "image" || !["image/jpeg", "image/png", "image/webp"].includes(result.blob.type)) throw new Error("Foto harus berupa JPEG, PNG, atau WebP.");
      if (result.blob.size > 10 * 1024 * 1024) throw new Error("Foto setelah dikompres masih lebih dari 10 MiB. Pilih foto yang lebih kecil.");
      setBusy("Mengirim foto…");
      const reserved = await journalRequest<{ id: string; expiresAt: number }>(`/v1/entries/${entry.id}/media`, { method: "POST", signal: controller.signal });
      asset = reserved.id;
      unsavedAssets.current.add(asset);
      if (!live(controller)) return;
      await journalRequest(`/v1/media/${asset}/content`, { method: "PUT", body: result.blob, signal: controller.signal });
      if (!live(controller)) return;
      insert({ type: "image", assetId: asset, caption: "" }, insertAt);
      inserted = true;
      setPendingFile(null);
      setNotice("Foto sudah terkirim. Simpan tulisan untuk menyertakannya.");
    } catch (failure) { await handleFailure(failure, controller); }
    finally {
      if (asset && !inserted) {
        unsavedAssets.current.delete(asset);
        void journalRequest(`/v1/media/${asset}`, { method: "DELETE" }).catch(() => {});
      }
      finish(controller);
    }
  }

  async function imageError() {
    if (accessLost.current || probes.current.size) return;
    const controller = new AbortController();
    probes.current.add(controller);
    try {
      await journalRequest<Entry>(`/v1/entries/${entry.id}`, { signal: controller.signal });
      if (active.current && !controller.signal.aborted) setError("Foto belum bisa ditampilkan. Periksa koneksi, lalu buka ulang tulisan setelah menyimpan perubahan.");
    } catch (failure) {
      if (active.current && !controller.signal.aborted) {
        if (failure instanceof JournalApiError && (failure.status === 403 || failure.status === 404 || failure.status === 401)) hidePrivate();
        else setError(journalError(failure));
      }
    } finally { probes.current.delete(controller); }
  }

  function close() {
    if (!guard.current || window.confirm("Tutup tulisan dan buang perubahan yang belum disimpan?")) onClose();
  }

  if (hidden) return <section className="j-editor"><p role="alert" className="j-message j-error">{error}</p><button type="button" onClick={onClose} className="j-button">Kembali ke buku</button></section>;
  const frozen = !!busy || !isAuthor;
  const imageCount = buffer.document.blocks.filter((block) => block.type === "image").length;
  return <section className="j-editor" aria-label={isAuthor ? "Editor jurnal" : "Tulisan jurnal"} aria-busy={!!busy}>
    <div className="j-editor-top">
      <button type="button" className="j-button" onClick={close} disabled={!!busy}><ArrowLeft size={18} aria-hidden="true" /> Kembali</button>
      <div className="j-visibility"><strong>{saved.state === "draft" ? "Draf pribadi" : shared ? "Terbit di buku bersama" : "Buku pribadi"}</strong><span>{buffer.entryDate} · {saved.state === "draft" ? "Hanya kamu" : shared ? "Anggota buku" : "Hanya kamu"}</span></div>
    </div>
    <div className="j-feedback" aria-live="polite" aria-atomic="true">{busy || notice || (dirty ? "Ada perubahan yang belum disimpan." : "Versi tersimpan.")}</div>
    {error && <p className="j-message j-error" role="alert">{error}</p>}
    {conflict && <section className="j-conflict" aria-label="Perubahan dari perangkat lain">
      <h2>Versi tersimpan sudah berubah</h2>
      <p>Tulisan lokalmu tetap ada. Bandingkan keduanya dan salin bagian yang ingin dipertahankan sebelum membuang perubahan lokal. Tidak ada penimpaan otomatis.</p>
      <div className="j-actions"><button type="button" className="j-button" disabled={!!busy} onClick={() => void fetchLatest()}>Ambil versi terbaru</button><button type="button" className="j-button" disabled={!!busy || !latest} onClick={discard}>Buang perubahan lokal & buka versi terbaru</button></div>
      {latest && <div className="j-comparison"><div><h3>Versi lokal</h3><DocumentView value={buffer} onImageError={() => void imageError()} /></div><div><h3>Versi terbaru · revisi {latest.revision}</h3><DocumentView value={latest} onImageError={() => void imageError()} /></div></div>}
    </section>}
    {!isAuthor && <p className="j-message">Kamu sedang membaca tulisan anggota lain. Hanya penulis yang dapat mengubah atau menghapusnya.</p>}
    {isAuthor && <div className="j-mode"><div className="j-tabs"><button type="button" className="j-button" aria-pressed={!preview} onClick={() => setPreview(false)}>Tulis</button><button type="button" className="j-button" aria-pressed={preview} onClick={() => setPreview(true)}>Pratinjau</button></div><button className="j-button j-quiet" onClick={() => setDetailsOpen(true)}>Detail & tampilan</button></div>}
    {isAuthor && detailsOpen && <JournalDialog title="Detail tulisan" busy={!!busy} onClose={() => setDetailsOpen(false)}>
      <fieldset className="j-meta" disabled={frozen}>
        <label htmlFor={`${id}-date`}>Tanggal<input id={`${id}-date`} type="date" value={buffer.entryDate} onChange={(event) => setBuffer({ ...buffer, entryDate: event.target.value })} /></label>
        <label htmlFor={`${id}-zone`}>Zona waktu<input id={`${id}-zone`} value={buffer.timezone} placeholder="Asia/Jakarta" autoComplete="off" spellCheck={false} onChange={(event) => setBuffer({ ...buffer, timezone: event.target.value })} /></label>
        <label htmlFor={`${id}-paper`}>Kertas<select id={`${id}-paper`} value={buffer.document.style.paper} onChange={(event) => setBuffer({ ...buffer, document: { ...buffer.document, style: { ...buffer.document.style, paper: event.target.value as JournalDocument["style"]["paper"] } } })}><option value="plain">Putih</option><option value="warm">Hangat</option><option value="rose">Mawar</option><option value="sage">Daun</option></select></label>
        <label htmlFor={`${id}-font`}>Huruf<select id={`${id}-font`} value={buffer.document.style.font} onChange={(event) => setBuffer({ ...buffer, document: { ...buffer.document, style: { ...buffer.document.style, font: event.target.value as JournalDocument["style"]["font"] } } })}><option value="sans">Sans</option><option value="serif">Serif</option><option value="handwritten">Tulisan tangan</option></select></label>
      </fieldset>
      <p className="j-muted">Perubahan detail ikut dikirim saat kamu menerbitkan tulisan.</p>
      {error && <p className="j-message j-error" role="alert">{error}</p>}
      <button type="button" className="j-button j-danger" disabled={!!busy || conflict} onClick={() => void mutate("delete")}><Trash2 size={18} aria-hidden="true" /> Hapus tulisan</button>
    </JournalDialog>}
    {isAuthor && !preview ? <>
      <fieldset disabled={frozen} className={`j-sheet j-writing j-paper-${buffer.document.style.paper} j-font-${buffer.document.style.font}`}>
        <legend className="j-sr">Isi tulisan</legend>
        <label className="j-title-label" htmlFor={`${id}-title`}>Judul <span>{points(buffer.title)}/160</span></label>
        <input className="j-title-input" id={`${id}-title`} value={buffer.title} placeholder="Hari ini, aku…" onChange={(event) => setBuffer({ ...buffer, title: event.target.value })} />
        {buffer.document.blocks.length === 0 && <p className="j-empty">Mulai dengan satu paragraf, foto, atau hal kecil yang ingin kamu ingat. Pilih bagian di bawah.</p>}
        {buffer.document.blocks.map((block, index) => <section className="j-block" key={keys[index]} aria-label={`${blockNames[block.type]} ${index + 1}`}>
          <details className="j-block-tools"><summary>{blockNames[block.type]} <span>· atur</span></summary><div><button type="button" className="j-icon-button" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Pindahkan bagian ${index + 1} ke atas`}><ArrowUp size={18} aria-hidden="true" /></button><button type="button" className="j-icon-button" disabled={index === buffer.document.blocks.length - 1} onClick={() => move(index, 1)} aria-label={`Pindahkan bagian ${index + 1} ke bawah`}><ArrowDown size={18} aria-hidden="true" /></button><button type="button" className="j-icon-button" onClick={() => remove(index)} aria-label={`Hapus bagian ${index + 1}`}><Trash2 size={18} aria-hidden="true" /></button></div></details>
          {"text" in block && <>
            {block.type === "heading" && <label className="j-inline-label">Tingkat subjudul<select value={block.level} onChange={(event) => updateBlock(index, { ...block, level: Number(event.target.value) as 1 | 2 | 3 })}><option value={1}>Besar</option><option value={2}>Sedang</option><option value={3}>Kecil</option></select></label>}
            <label className="j-sr" htmlFor={`${id}-text-${index}`}>{blockNames[block.type]} {index + 1}</label>
            <textarea id={`${id}-text-${index}`} className={`j-text-input ${block.type === "heading" ? `j-level-${block.level}` : block.type === "quote" ? "j-quote-input" : ""}`} rows={block.type === "paragraph" ? 4 : 2} value={block.text} placeholder={block.type === "quote" ? "Kata-kata yang ingin disimpan…" : "Tulis di sini…"} onChange={(event) => updateBlock(index, { ...block, text: event.target.value })} />
          </>}
          {block.type === "image" && <figure className="j-photo"><img src={journalMediaUrl(block.assetId)} crossOrigin="use-credentials" referrerPolicy="no-referrer" alt={block.caption || "Foto dalam jurnal"} onError={() => void imageError()} /><label htmlFor={`${id}-caption-${index}`}>Keterangan foto <span>{points(block.caption)}/500</span></label><textarea id={`${id}-caption-${index}`} rows={2} value={block.caption} onChange={(event) => updateBlock(index, { ...block, caption: event.target.value })} /></figure>}
          {block.type === "divider" && <hr className="j-rule" />}
          {block.type === "sticker" && <div className="j-sticker-options" role="group" aria-label="Pilih stiker">{(Object.keys(stickers) as Array<keyof typeof stickers>).map((name) => { const Icon = stickers[name]; return <button key={name} type="button" aria-pressed={block.stickerId === name} aria-label={stickerNames[name]} onClick={() => updateBlock(index, { type: "sticker", stickerId: name })}><Icon size={32} aria-hidden="true" /><span>{stickerNames[name]}</span></button>; })}</div>}
        </section>)}
      </fieldset>
      <details className="j-insert-wrap"><summary><Plus size={18} />Tambahkan bagian atau foto</summary>
      <fieldset className="j-insert" disabled={frozen}>
        <legend>Tambahkan ke tulisan</legend>
        <label htmlFor={`${id}-position`}>Posisi<select id={`${id}-position`} value={Math.min(insertAt, buffer.document.blocks.length)} onChange={(event) => setInsertAt(Number(event.target.value))}><option value={0}>Di awal tulisan</option>{buffer.document.blocks.map((_, index) => <option key={keys[index]} value={index + 1}>Setelah bagian {index + 1}</option>)}</select></label>
        <label htmlFor={`${id}-kind`}>Jenis bagian<select id={`${id}-kind`} value={insertType} onChange={(event) => setInsertType(event.target.value as InsertType)}>{(["paragraph", "heading", "quote", "divider", "sticker"] as const).map((type) => <option key={type} value={type}>{blockNames[type]}</option>)}</select></label>
        <button type="button" className="j-button" disabled={buffer.document.blocks.length >= 200} onClick={insertText}><Plus size={18} aria-hidden="true" /> Tambah bagian</button>
        <label className="j-file-label" htmlFor={`${id}-photo`}><ImagePlus size={18} aria-hidden="true" /> Tambah foto<input id={`${id}-photo`} type="file" accept="image/*" disabled={imageCount >= 20 || buffer.document.blocks.length >= 200 || !!pendingFile} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(file); }} /></label>
        <p className="j-limit">{buffer.document.blocks.length}/200 bagian · {imageCount}/20 foto · {textCount(buffer.document).toLocaleString("id-ID")}/50.000 karakter. Foto dikompres sebelum dikirim, maksimal 10 MiB per foto.</p>
      </fieldset>
      </details>
    </> : <DocumentView value={buffer} onImageError={() => void imageError()} />}
    {pendingFile && <div className="j-message"><p>Foto belum masuk ke tulisan: {pendingFile.name}. File hanya disimpan sementara di tab ini.</p><div className="j-actions">{busy ? <button type="button" className="j-button" onClick={() => { request.current?.abort(); setNotice("Pengiriman dibatalkan. Kamu bisa mencoba lagi."); }}>Batalkan pengiriman foto</button> : <><button type="button" className="j-button" onClick={() => void upload(pendingFile)}>Coba kirim foto lagi</button><button type="button" className="j-button" onClick={() => setPendingFile(null)}>Buang foto yang belum terkirim</button></>}</div></div>}
    {isAuthor && <div className="j-editor-bottom"><div className="j-actions"><button type="button" className="j-button j-primary" disabled={!!busy || conflict || !!pendingFile} onClick={() => void mutate("publish")}><Send size={18} aria-hidden="true" />{saved.state === "draft" ? "Terbitkan" : "Terbitkan perubahan"}</button></div><p>{shared ? "Isi terbaru langsung terlihat oleh anggota buku setelah diterbitkan." : "Tulisan tetap hanya terlihat olehmu."}</p></div>}
  </section>;
}
