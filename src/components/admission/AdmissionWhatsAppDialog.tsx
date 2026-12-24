import { useState } from "react";
import { Copy, MessageCircle, RotateCcw } from "lucide-react";
import { applicantStatusLabels } from "../../lib/admission";
import { admissionMessageLink, admissionWhatsAppNumber } from "../../lib/admissionMessages";
import { applicationStatus, type ApplicationRow } from "../../lib/admissionWorkspace";
import { Dialog } from "../ui/dialog";
import { Button } from "../ui/button";

export function AdmissionWhatsAppDialog({ row, template, onClose }: {
  row: ApplicationRow; template: string; onClose: () => void;
}) {
  const [text, setText] = useState(template);
  const [feedback, setFeedback] = useState("");
  const number = admissionWhatsAppNumber(row.applicants.phone);
  const href = admissionMessageLink(row.applicants.phone, text);

  function change(value: string) {
    setText(value);
    setFeedback("");
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(text.trim());
      setFeedback("Pesan disalin.");
    } catch {
      setFeedback("Pilih teks pesan lalu salin secara manual.");
    }
  }

  return <Dialog title="Pesan keputusan" onClose={onClose} className="admission-message-dialog">
    <div className="admission-detail-panel">
      <div className="admission-choice-summary">
        {row.applicants.full_name}{number && <span>+{number}</span>}
        <span>{row.programs?.name} · {applicantStatusLabels[applicationStatus(row)]}</span>
      </div>
      <label className="grid gap-2 text-sm font-medium">
        Isi pesan WhatsApp
        <textarea className="field-control" value={text} rows={12} onChange={(event) => change(event.target.value)} />
      </label>
      <p className="text-sm text-muted-foreground">Periksa nama dan isi pesan. Anda tetap perlu menekan Kirim di WhatsApp. Perubahan teks hanya berlaku untuk pesan ini.</p>
      {!number && <p className="program-error" role="alert">Nomor WhatsApp tidak valid. Salin pesan dan pastikan nomor tujuan dengan panitia.</p>}
      {feedback && <p role="status" className="text-sm">{feedback}</p>}
      <div className="admission-detail-actions">
        <Button variant="ghost" disabled={text === template} onClick={() => change(template)}><RotateCcw size={16} />Pulihkan templat</Button>
        <Button variant="outline" disabled={!text.trim()} onClick={() => void copy()}><Copy size={16} />Salin pesan</Button>
        {href ? <Button asChild>
          <a href={href} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} />Buka WhatsApp</a>
        </Button> : <Button disabled>Buka WhatsApp</Button>}
      </div>
    </div>
  </Dialog>;
}
