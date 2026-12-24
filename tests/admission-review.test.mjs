import { test } from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import { admissionWorkbook } from "../src/lib/admissionExcel.ts";
import { admissionDecisionMessage, admissionMessageLink, admissionWhatsAppNumber } from "../src/lib/admissionMessages.ts";
import { admissionFollowUp, filterApplications, summarizeApplications } from "../src/lib/admissionWorkspace.ts";

const row = {
  id: "A", program_id: "p1", applicant_id: "person", review_status: "accepted_next",
  applicants: { full_name: "Siti & Hana", email: "siti@example.test", phone: "081234567890", status: "submitted", city: "Bogor" },
  programs: { code: "PKGQ", name: "Kelas Al-Qur’an & Adab" },
  admission_pretest_assignments: { purpose: "selection", status: "passed", score: 85.5 },
  notes: "RAHASIA", created_at: "2026-12-10T17:00:00.000Z", selection_required: true,
  selection_approved_at: "2026-12-10T19:00:00.000Z",
};
const rejected = { ...row, id: "B", review_status: "rejected", admission_pretest_assignments: { purpose: "selection", status: "below_minimum", score: 0 } };
const plain = { ...rejected, id: "C", admission_pretest_assignments: null };
const accepted = { ...row, id: "D", review_status: "accepted" };

test("admission filters distinguish reservations from the current class and test-only follow-up", () => {
  const rows = [row, rejected, plain, accepted];
  const stats = summarizeApplications(rows);
  assert.equal(stats.accepted, 1);
  assert.equal(stats.accepted_next, 1);
  assert.equal(stats.pending, 0);
  assert.equal(stats.rejected, 2);
  assert.deepEqual(filterApplications(rows, "all", "next_group", ""), [row, rejected]);
  assert.deepEqual(filterApplications(rows, "all", "with_pretest", ""), [row, rejected, accepted]);
  assert.deepEqual(filterApplications(rows, "p1", "accepted_next", ""), [row]);
  assert.equal(admissionFollowUp(plain), null);
  assert.equal(admissionFollowUp(accepted), null);
});

test("decision messages match the actual decision and are private until a WhatsApp link is opened", () => {
  assert.equal(admissionDecisionMessage(plain), null);
  assert.equal(admissionDecisionMessage({ ...row, review_status: "under_review" }), null);
  assert.match(admissionDecisionMessage(accepted), /diterima .* pada sesi ini/);
  assert.match(admissionDecisionMessage(row), /diterima .* untuk sesi berikutnya/);
  assert.match(admissionDecisionMessage(rejected), /belum dapat menerima/);
  assert.match(admissionDecisionMessage(rejected), /memasukkan Anda ke rombongan belajar .* berikutnya/);
  for (const item of [row, rejected, accepted]) {
    const text = admissionDecisionMessage(item);
    assert.ok(text.includes(row.programs.name));
    assert.ok(text.includes(row.applicants.full_name));
    assert.doesNotMatch(text, /RAHASIA|85\.5|siti@example|pre-test/);
    const url = new URL(admissionMessageLink("0812 3456 7890", text));
    assert.equal(url.origin + url.pathname, "https://wa.me/6281234567890");
    assert.equal(url.searchParams.get("text"), text);
    assert.equal(url.searchParams.size, 1);
  }
  assert.equal(admissionMessageLink("081234567890", "  "), null);
  for (const bad of [null, "", "000", "628", "628abc8888888888", "https://wa.me/6281234567890"]) {
    assert.equal(admissionWhatsAppNumber(bad), null);
  }
  assert.equal(admissionWhatsAppNumber("+62 812-3456-7890"), "6281234567890");
  assert.equal(admissionMessageLink("+81 90 1234 5678", "Tes"), "https://wa.me/819012345678?text=Tes");
});

test("the Excel file contains the full filtered order, score zero and text-only contact data", () => {
  const unsafe = { ...row, applicants: { ...row.applicants, full_name: "=A1<&>\u0000" } };
  const selected = filterApplications([unsafe, rejected, plain, ...Array(500).fill(row)], "p1", "next_group", "");
  const archive = unzipSync(admissionWorkbook(selected));
  const xml = strFromU8(archive["xl/worksheets/sheet1.xml"]);
  assert.ok(archive["[Content_Types].xml"] && archive["xl/styles.xml"] && archive["xl/workbook.xml"]);
  assert.match(xml, /autoFilter ref="A1:Q503"/);
  assert.match(xml, /state="frozen"/);
  assert.match(xml, /<c r="B2" t="inlineStr"[^>]*><is><t [^>]*>=A1&lt;&amp;&gt;<\/t>/);
  assert.match(xml, /<c r="D2" t="inlineStr"[^>]*><is><t [^>]*>081234567890<\/t>/);
  assert.match(xml, /<c r="L3" s="0"><v>0<\/v>/);
  assert.match(xml, /Diterima untuk sesi berikutnya/);
  assert.doesNotMatch(xml, /RAHASIA|<f>|Tanpa pre-test|\u0000/);
  assert.throws(() => admissionWorkbook([]), RangeError);
});
