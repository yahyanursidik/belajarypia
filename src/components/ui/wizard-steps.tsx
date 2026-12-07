import { Check } from "lucide-react";
export function WizardSteps({ steps, current, onSelect, disabled, lastSelectable = steps.length - 1 }: {
  steps: readonly string[];
  current: number;
  onSelect?: (index: number) => void;
  disabled?: boolean;
  lastSelectable?: number;
}) {
  return (
    <ol style={onSelect ? undefined : { gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
      className={onSelect ? "wizard-steps wizard-steps--interactive" : "wizard-steps"} aria-label="Langkah proses">
      {steps.map((step, index) => {
        const label = <><span>{current > index ? <Check size={15} aria-hidden="true" /> : index + 1}</span><strong>{step}</strong></>;
        return <li key={step} aria-current={current === index ? "step" : undefined} data-complete={current > index}>
          {onSelect ? <button type="button" disabled={disabled || index > lastSelectable} onClick={() => onSelect(index)}>{label}</button> : label}
        </li>;
      })}
    </ol>
  );
}
