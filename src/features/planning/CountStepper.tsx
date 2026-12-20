/**
 * Count stepper for recipe/drink selections (Phase 4, P4-W02/P4-W04).
 *
 * Controlled by the subscription-backed selection value: buttons and
 * the number input report the new count (0..99, fractions such as 0.5
 * accepted via direct input, NaN sanitized to 0) through `onChange`,
 * and the parent writes exactly that one leaf through the plan
 * repository. The +/- buttons step by 1; direct input allows decimals.
 * Remote changes flow back in through `value`.
 */

import { sanitizeCount } from './format';

export interface CountStepperProps {
  /** Recipe/drink title, used for accessible labels. */
  label: string;
  value: number;
  onChange(value: number): void | Promise<void>;
}

export default function CountStepper({ label, value, onChange }: CountStepperProps) {
  const inputId = `count-${label.replace(/[^0-9A-Za-zäöüÄÖÜß]+/g, '-')}`;
  const current = sanitizeCount(value);

  const handleInputChange = (raw: string): void => {
    // Number('') is 0 and Number(garbage) is NaN -> sanitizeCount maps
    // both to a valid count (0), as specified for the steppers.
    void onChange(sanitizeCount(Number(raw)));
  };

  return (
    <span className="count-stepper">
      <button
        type="button"
        aria-label={`${label} verringern`}
        disabled={current <= 0}
        onClick={() => void onChange(sanitizeCount(current - 1))}
      >
        −
      </button>
      <label htmlFor={inputId} className="visually-hidden">
        {`${label} Anzahl`}
      </label>
      <input
        id={inputId}
        aria-label={`${label} Anzahl`}
        type="number"
        inputMode="decimal"
        min={0}
        max={99}
        step="any"
        value={current}
        onChange={(event) => handleInputChange(event.currentTarget.value)}
      />
      <button
        type="button"
        aria-label={`${label} erhöhen`}
        disabled={current >= 99}
        onClick={() => void onChange(sanitizeCount(current + 1))}
      >
        +
      </button>
    </span>
  );
}
