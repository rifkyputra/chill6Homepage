import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

/** Native modal owns focus trapping; mount only while the panel is open. */
export function JournalDialog({ title, children, onClose, busy = false }: { title: string; children: ReactNode; onClose: () => void; busy?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); previous?.focus(); };
  }, []);
  return <dialog ref={ref} className="j-dialog" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <div className="j-dialog-top"><h2 id={titleId}>{title}</h2><button autoFocus className="j-button j-icon" aria-label="Tutup panel" disabled={busy} onClick={onClose}><X size={20} /></button></div>
    <div className="j-dialog-body">{children}</div>
  </dialog>;
}
