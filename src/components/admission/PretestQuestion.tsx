import type { CandidateQuestion } from "../../lib/admissionPretest";

export function PretestQuestion({ question, index, answer, onAnswer }: {
  question: CandidateQuestion;
  index: number;
  answer: number | undefined;
  onAnswer: (value: number) => void;
}) {
  return (
    <fieldset className="pretest-question">
      <legend>
        {question.topic && <span className="pretest-topic">{question.topic}</span>}
        <span>{question.prompt}</span>
      </legend>
      <div className="pretest-options">
        {question.options.map((option, optionIndex) => (
          <label key={optionIndex}>
            <input type="radio" name={`pretest-answer-${index}`} checked={answer === optionIndex}
              onChange={() => onAnswer(optionIndex)} />
            <span>{option}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
