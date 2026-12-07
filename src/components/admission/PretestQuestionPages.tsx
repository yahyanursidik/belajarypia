import { pretestQuestionsPerPage } from "../../lib/admissionPretest";

export function PretestQuestionPages({ total, start, onChange, disabled }: {
  total: number;
  start: number;
  onChange: (start: number) => void;
  disabled?: boolean;
}) {
  const pages = Math.ceil(total / pretestQuestionsPerPage);
  if (pages <= 1) return null;
  return (
    <label className="pretest-field pretest-page-picker">
      Rentang soal
      <select className="field-control" value={start} disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}>
        {Array.from({ length: pages }, (_, page) => {
          const offset = page * pretestQuestionsPerPage;
          const end = Math.min(offset + pretestQuestionsPerPage, total);
          return <option key={offset} value={offset}>{offset + 1}–{end} dari {total}</option>;
        })}
      </select>
    </label>
  );
}
