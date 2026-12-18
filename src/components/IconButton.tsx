/**
 * Shared icon-only button (38px square outline by default, 32px ghost
 * with `variant="ghost"`, e.g. the modal close). The accessible name
 * comes from `label`; `title` defaults to it. The icon itself is a
 * decorative child (shared glyphs live in `src/components/`, e.g.
 * `ShareIcon`), so the button never relies on icon-only text.
 */
import type { ButtonHTMLAttributes, ReactNode } from 'react';

export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  /** Accessible label for the icon-only button. */
  label: string;
  variant?: 'default' | 'ghost';
  children: ReactNode;
}

export function IconButton({
  label,
  title,
  variant = 'default',
  className,
  type = 'button',
  children,
  ...props
}: IconButtonProps) {
  const classes = [
    'icon-button',
    variant === 'ghost' ? 'icon-button-ghost' : null,
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button
      type={type}
      className={classes}
      aria-label={label}
      title={title ?? label}
      {...props}
    >
      {children}
    </button>
  );
}

export default IconButton;
