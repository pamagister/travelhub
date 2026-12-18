/**
 * Shared square red trash/delete button (`button.trash-button` in
 * `src/index.css` + `TrashIcon`): member delete, bring-list hide,
 * handover reset, manual items and expense/settlement deletes.
 * `label` is the accessible name (usually "<name> löschen"); `title`
 * defaults to it.
 */
import type { ButtonHTMLAttributes } from 'react';
import TrashIcon from './TrashIcon';

export interface TrashButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  /** Accessible label, e.g. `${name} löschen`. */
  label: string;
}

export function TrashButton({ label, title, className, type = 'button', ...props }: TrashButtonProps) {
  return (
    <button
      type={type}
      className={['trash-button', className].filter(Boolean).join(' ')}
      aria-label={label}
      title={title ?? label}
      {...props}
    >
      <TrashIcon />
    </button>
  );
}

export default TrashButton;
