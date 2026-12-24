import { strToU8, zipSync } from "fflate";
import { applicantStatusLabels } from "./admission.ts";
import { pretestPurposeLabels, pretestStatusLabels } from "./admissionPretest.ts";
import { admissionFollowUp, applicationSelectionStage, applicationStatus, type ApplicationRow } from "./admissionWorkspace.ts";

export const admissionExcelType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const columns = [
  ["No.", 7], ["Nama", 33], ["Email", 35], ["WhatsApp", 21], ["Domisili", 22], ["Jenis kelamin", 18],
  ["Kode program", 18], ["Program", 38], ["Jadwal pilihan", 24], ["Tujuan pre-test", 20], ["Status pre-test", 30],
  ["Nilai / 100", 15], ["Seleksi", 23], ["Keputusan", 34], ["Tindak lanjut", 44],
  ["Masuk (WIB)", 23], ["Diperbarui (WIB)", 23],
] as const;

function wibSerial(date?: string | null) {
  const timestamp = Date.parse(date ?? "");
  return Number.isFinite(timestamp) ? (timestamp + 7 * 3600000) / 86400000 + 25569 : null;
}

function values(row: ApplicationRow, index: number) {
  const a = row.applicants;
  const test = row.admission_pretest_assignments;
  const selection = applicationSelectionStage(row);
  return [
    index + 1, a.full_name, a.email, a.phone, a.city,
    a.gender === "male" ? "Laki-laki" : a.gender === "female" ? "Perempuan" : a.gender,
    row.programs?.code, row.programs?.name, row.preferred_schedule, test && pretestPurposeLabels[test.purpose],
    test ? pretestStatusLabels[test.status] : "Tanpa pre-test", test?.score,
    selection === "approved" ? "Lolos seleksi" : selection === "pending" ? "Menunggu seleksi" : null,
    applicantStatusLabels[applicationStatus(row)], admissionFollowUp(row),
    wibSerial(row.created_at), wibSerial(row.review_updated_at),
  ];
}

// Inline strings preserve leading zeroes and keep applicant text out of Excel
// formulas. Escape both XML and the spreadsheet _xHHHH_ character convention.
function xml(value: string) {
  return value.replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
    .replace(/_(?=x[0-9a-f]{4}_)/gi, "_x005F_")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function excelRow(items: (string | number | null | undefined)[], row: number) {
  const cells = items.map((value, i) => {
    if (value == null) return "";
    const ref = String.fromCharCode(65 + i) + row;
    if (typeof value === "number") return `<c r="${ref}" s="${i >= 15 ? 2 : 0}"><v>${value}</v></c>`;
    return `<c r="${ref}" t="inlineStr" s="${row === 1 ? 1 : 0}"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
  });
  return `<row r="${row}" ht="${row === 1 ? 26 : 20}" customHeight="1">${cells.join("")}</row>`;
}

const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageRel = "http://schemas.openxmlformats.org/package/2006/relationships";
const sheetType = "application/vnd.openxmlformats-officedocument.spreadsheetml";

export function admissionWorkbook(rows: ApplicationRow[]) {
  if (!rows.length || rows.length > 1048575) throw new RangeError("Persempit filter pendaftaran untuk membuat berkas Excel.");
  const widths = columns.map(([, width], i) => `<col min="${i+1}" max="${i+1}" width="${width}" customWidth="1"/>`).join("");
  const header = excelRow(columns.map(([label]) => label), 1);
  const body = rows.map((row, i) => excelRow(values(row, i), i + 2)).join("");
  const range = `A1:${String.fromCharCode(64 + columns.length)}${rows.length + 1}`;
  const file = (content: string) => strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + content);
  return zipSync({
    "[Content_Types].xml": file(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="${sheetType}.sheet.main+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="${sheetType}.worksheet+xml"/>
      <Override PartName="/xl/styles.xml" ContentType="${sheetType}.styles+xml"/></Types>`),
    "_rels/.rels": file(`<Relationships xmlns="${packageRel}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": file(`<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Pendaftaran" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": file(`<Relationships xmlns="${packageRel}">
      <Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/>
      <Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`),
    "xl/styles.xml": file(`<styleSheet xmlns="${main}">
      <numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy hh:mm"/></numFmts>
      <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>
      <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF196551"/><bgColor indexed="64"/></patternFill></fill></fills>
      <borders count="1"><border/></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="3"><xf xfId="0"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf><xf xfId="0" numFmtId="164" applyNumberFormat="1"/></cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`),
    "xl/worksheets/sheet1.xml": file(`<worksheet xmlns="${main}"><dimension ref="${range}"/>
      <sheetViews><sheetView workbookViewId="0"><pane xSplit="2" ySplit="1" topLeftCell="C2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>
      <cols>${widths}</cols><sheetData>${header}${body}</sheetData><autoFilter ref="${range}"/></worksheet>`),
  }, { level: 3 });
}
