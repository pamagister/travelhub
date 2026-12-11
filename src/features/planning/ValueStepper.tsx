/**
 * Decimal +/- stepper for beverage/non-food values (#11).
 *
 * Same interaction as `CountStepper` (recipe counts), but for
 * fractional display values: buttons step by `step`, direct input is
 * accepted (German comma allowed), and results are rounded to the
 * step's precision so 0.1 steps do not accumulate float dust. The
 * parent converts display <-> stored units (e.g. bottles <-> litres,
 * kg <-> grams) and owns persistence.
 */

export interface ValueStepperProps {
  /** Item name, used for accessible labels. */
  label: string;
  /** Current value in display units. */
  value: number;
  /** Step applied by the +/- buttons (0.1, 0.5, 1, …). */
  step: number;
  onChange(value: number): void | Promise<void>;
}

function precisionForStep(step: number): number {
  if (!(step > 0)) {
    return 0;
  }
  return Math.max(0, -Math.floor(Math.log10(step)));
}

function roundToPrecision(value: number, precision: number): number {
  return Number(value.toFixed(precision));
}

export function parseStepperValue(raw: string): number | null {
  const trimmed = raw.trim().replace(',', '.');
  if (trimmed === '') {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export default function ValueStepper({
  label,
  value,
  step,
  onChange,
}: ValueStepperProps) {
  const precision = precisionForStep(step);
  const current = Number.isFinite(value) && value > 0 ? value : 0;
  const inputId = `stepper-${label.replace(/[^0-9A-Za-zäöüÄÖÜß]+/g, '-')}`;

  const apply = (next: number): void => {
    void onChange(roundToPrecision(Math.max(0, next), precision));
  };

  return (
    <span className="count-stepper">
      <button
        type="button"
        aria-label={`${label} verringern`}
        disabled={current <= 0}
        onClick={() => apply(current - step)}
      >
        −
      </button>
      <label htmlFor={inputId} className="visually-hidden">
        {label}
      </label>
      <input
        id={inputId}
        aria-label={label}
        type="number"
        inputMode="decimal"
        min={0}
        step={step}
        value={current}
        onChange={(event) => {
          const parsed = parseStepperValue(event.currentTarget.value);
          if (parsed !== null) {
            apply(parsed);
          }
        }}
        onBlur={(event) => {
          if (parseStepperValue(event.currentTarget.value) === null) {
            apply(0);
          }
        }}
      />
      <button
        type="button"
        aria-label={`${label} erhöhen`}
        onClick={() => apply(current + step)}
      >
        +
      </button>
    </span>
  );
}
