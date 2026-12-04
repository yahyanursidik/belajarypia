const wibDateFormatter = new Intl.DateTimeFormat("en", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const wibDateTimeFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  dateStyle: "medium",
  timeStyle: "short",
});

export function validDateKey(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}
export function wibDateKey(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value))
    return validDateKey(value) ? value : "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const parts = wibDateFormatter.formatToParts(date);
  const pick = (key: string) => parts.find((p) => p.type === key)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}
export function inWibDateRange(value: string, from: string, to: string) {
  if (!from && !to) return true;
  const date = wibDateKey(value);
  return !!date && (!from || date >= from) && (!to || date <= to);
}

export function formatWibDateTime(value: string | null | undefined) {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  return wibDateTimeFormatter.format(new Date(value));
}

export function toWibDateTimeLocal(value: string | null | undefined) {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  return new Date(Date.parse(value) + 7 * 3_600_000).toISOString().slice(0, 16);
}

export function fromWibDateTimeLocal(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const parsed = new Date(value + "+07:00");
  if (!Number.isFinite(parsed.getTime()) || toWibDateTimeLocal(parsed.toISOString()) !== value) return null;
  return parsed.toISOString();
}
