import { CheckCheck, CloudOff, HardDrive, RefreshCw, TriangleAlert } from "lucide-react";
import { needsSave } from "../../lib/pretestDraft";
import type { PretestSession } from "../../lib/pretestSession";
import { Button } from "../ui/button";

type Snapshot = ReturnType<PretestSession["snapshot"]>;

function indicator({ online, storage, phase, work, server, submitting }: Snapshot) {
  const pending = needsSave(server, work);
  if (submitting) return { Icon: RefreshCw, label: "Mengirim jawaban…" };
  if (storage !== "device" && pending) return {
    Icon: TriangleAlert, warn: true, label: "Jangan tutup tab. Penyimpanan perangkat tidak tersedia. Tunggu draf tersimpan di server.",
  };
  if (work.conflicts.length) return { Icon: TriangleAlert, warn: true, label: "Ada perbedaan jawaban antarperangkat." };
  if (phase === "blocked") return { Icon: TriangleAlert, warn: true, label: "Draf belum tersinkron." };
  if (!online || phase === "retry") return {
    Icon: CloudOff, warn: true,
    label: `${online ? "Server belum terhubung." : "Koneksi terputus."} ${pending ? "Draf tersimpan di perangkat ini." : "Anda bisa tetap mengerjakan."} Draf akan disinkronkan otomatis saat tersambung.`,
  };
  if (phase === "checking") return { Icon: RefreshCw, label: "Memeriksa draf di server…" };
  if (phase === "saving") return { Icon: RefreshCw, label: "Menyinkronkan draf…" };
  if (pending) return { Icon: HardDrive, label: "Draf tersimpan di perangkat ini" };
  return { Icon: CheckCheck, label: "Draf tersimpan di server" };
}

export function PretestSaveStatus({ state, session, reload }: {
  state: Snapshot; session: PretestSession; reload: () => void;
}) {
  const { Icon, warn, label } = indicator(state);
  const { work, server, notice, phase } = state;
  const conflict = work.conflicts[0];
  const question = server.questions?.[conflict];
  const remote = server.answers?.[conflict];
  return (
    <div className="pretest-sync" data-warning={warn || undefined}>
      <p role="status"><Icon size={17} aria-hidden="true" />{label}</p>
      {notice && <p role="alert">{notice}</p>}
      {phase === "blocked" && <Button variant="outline" onClick={reload}>Periksa ulang akses</Button>}
      {question && remote !== undefined && <section aria-label="Perbedaan jawaban" className="pretest-conflict">
        <strong>Soal {conflict + 1} · {question.prompt}</strong>
        <p>Soal ini juga dijawab di perangkat lain. Pilih jawaban yang ingin disimpan.</p>
        <Button variant="outline" onClick={() => session.answer(conflict, work.answers[conflict])}>
          Dari perangkat ini · {question.options[work.answers[conflict]]}
        </Button>
        <Button variant="outline" onClick={() => session.answer(conflict, remote)}>
          Dari server · {question.options[remote]}
        </Button>
      </section>}
    </div>
  );
}
