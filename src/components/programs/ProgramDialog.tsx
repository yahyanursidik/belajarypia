import type { ReactNode, RefObject } from "react";
import { Dialog } from "../ui/dialog";

export function ProgramDialog({
  title,
  description,
  children,
  onClose,
  busy,
  error,
  wide = false,
  initialFocus,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  onClose: () => void;
  busy: boolean;
  error?: string | null;
  wide?: boolean;
  initialFocus?: RefObject<HTMLElement | null>;
}) {
  return (
    <Dialog
      title={title}
      description={description}
      initialFocus={initialFocus}
      onClose={onClose}
      busy={busy}
      className={
        wide ? "program-dialog program-dialog--wide" : "program-dialog"
      }
    >
      {error && (
        <p className="program-error" role="alert">
          {error}
        </p>
      )}
      <fieldset disabled={busy} className="program-dialog-content">
        {children}
      </fieldset>
    </Dialog>
  );
}
