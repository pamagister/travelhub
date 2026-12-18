/**
 * Shared text button with the app's button variants (see `.button-primary`,
 * `.secondary-action`, `.button-danger` and `.primary-action` in
 * `src/index.css`).
 *
 * `primary` is the filled default action (the former implicit
 * `.panel button` look, now explicit at the call site); `hero` keeps the
 * larger home-screen treatment. `secondary` is the cancel/secondary side
 * of an action pair, `danger` a destructive confirmation. Every other
 * native button attribute (type, disabled, onClick, aria-label, …) is
 * passed through unchanged.
 */
import type { ButtonHTMLAttributes } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'danger';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** `hero` keeps the larger primary treatment (home screen / modal). */
  size?: 'default' | 'hero';
}

export function Button({
  variant = 'primary',
  size = 'default',
  className,
  type = 'button',
  ...props
}: ButtonProps) {
  const variantClass =
    variant === 'secondary'
      ? 'secondary-action'
      : variant === 'danger'
        ? 'button-danger'
        : size === 'hero'
          ? 'primary-action'
          : 'button-primary';
  return (
    <button
      type={type}
      className={[variantClass, className].filter(Boolean).join(' ')}
      {...props}
    />
  );
}

export default Button;
