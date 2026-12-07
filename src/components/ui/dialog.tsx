import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import { X } from "lucide-react";
import { Button } from "./button";

const activeDialogs = new Set<HTMLDialogElement>();
let previousBodyOverflow = "";

export function Dialog({ title, description, children, footer, onClose, busy = false, className = "", initialFocus }: {
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  busy?: boolean;
  className?: string;
  initialFocus?: RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement;
    if(!activeDialogs.size)previousBodyOverflow=document.body.style.overflow;
    if(dialog)activeDialogs.add(dialog);
    dialog?.showModal();
    initialFocus?.current?.focus({ preventScroll: true });
    document.body.style.overflow = "hidden";
    return () => {
      dialog?.close();
      if(dialog)activeDialogs.delete(dialog);
      if(!activeDialogs.size)document.body.style.overflow=previousBodyOverflow;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [initialFocus]);
  return <dialog ref={ref} className={`workspace-dialog ${className}`} aria-labelledby={titleId}
    aria-describedby={description ? descriptionId : undefined} aria-busy={busy}
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
    <header className="workspace-dialog__header"><div className="min-w-0">
      <h2 id={titleId}>{title}</h2>
      {description && <p className="workspace-dialog__description" id={descriptionId}>{description}</p>}
    </div>
      <Button type="button" variant="ghost" size="icon" onClick={onClose} disabled={busy} aria-label="Tutup dialog"><X className="h-4 w-4" /></Button>
    </header>
    <div className="workspace-dialog__body">{children}</div>
    {footer && <footer className="workspace-dialog__footer">{footer}</footer>}
  </dialog>;
}
