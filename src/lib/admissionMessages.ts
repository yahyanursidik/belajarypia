import { applicationStatus, type ApplicationRow } from "./admissionWorkspace.ts";
import { createWhatsAppLink, normalizeWhatsAppNumber } from "./contact.ts";

const singleLine = (value: string) => value.replace(/\s+/g, " ").trim();

export function admissionWhatsAppNumber(value?: string | null) {
  if (!value || !/^\+?[\d\s().-]+$/.test(value.trim())) return null;
  const phone = value.trim().startsWith("+") ? value.replace(/\D/g, "") : normalizeWhatsAppNumber(value);
  return phone && /^[1-9]\d{7,14}$/.test(phone) && (!phone.startsWith("62") || /^628\d{7,12}$/.test(phone))
    ? phone : null;
}

export function admissionMessageLink(phone: string | null, text: string) {
  const number = admissionWhatsAppNumber(phone);
  return number && text.trim() ? createWhatsAppLink(number, text.trim()) : null;
}

// Only bring the two public display names into the message. Never include
// review notes, pre-test results, access keys or internal identifiers.
export function admissionDecisionMessage(row: ApplicationRow) {
  if (!row.admission_pretest_assignments || !row.programs) return null;
  const name = singleLine(row.applicants.full_name);
  const program = singleLine(row.programs.name);
  const opening = `Assalamu’alaikum warahmatullahi wabarakatuh, ${name}.

Jazakumullahu khairan atas waktu dan kesungguhan Anda mengikuti proses pendaftaran ${program}.`;
  let decision: string;
  switch (applicationStatus(row)) {
    case "accepted":
      decision = `Alhamdulillah, Anda diterima sebagai peserta ${program} pada sesi ini. Selamat bergabung! Kami senang bisa belajar bersama Anda.

Panitia akan mengabarkan jadwal dan langkah persiapan belajar. Silakan balas pesan ini jika ada yang ingin ditanyakan.`;
      break;
    case "accepted_next":
      decision = `Alhamdulillah, Anda diterima sebagai peserta ${program} untuk sesi berikutnya. Tempat Anda sudah kami catat sehingga Anda tidak perlu mendaftar ulang.

Insyaallah, kami akan menghubungi Anda saat jadwal dan pembagian rombongan belajar sudah siap. Terima kasih telah bersedia menunggu.`;
      break;
    case "rejected":
      decision = `Mohon maaf, pada sesi ini kami belum dapat menerima Anda. Kami menghargai ikhtiar Anda dan berharap semangat belajar Anda tetap terjaga.

Insyaallah, kami akan memasukkan Anda ke rombongan belajar ${program} pada sesi berikutnya. Kami akan menghubungi Anda kembali saat jadwalnya sudah tersedia. Jika ada yang ingin ditanyakan, kami siap membantu.`;
      break;
    default: return null;
  }
  return `${opening}

${decision}

Semoga Allah memudahkan langkah Anda dalam menuntut ilmu dan memberkahinya.

Wassalamu’alaikum warahmatullahi wabarakatuh.
Panitia ${program}`;
}
