import React from 'react';
import { Link, LinkProps } from 'react-router-dom';
import type { ButtonVariant, Size } from '@forma/ui';

/**
 * The Pokédex UI kit: Forma's components (from the vendored @forma/ui
 * artifact) plus the few pieces Forma does not offer.
 *
 * - Button, IconButton, Card, Chip, Skeleton, Select, EmptyState,
 *   ErrorState, OfflineBanner and the toasts are Forma's own.
 * - ButtonLink is a router link that looks like a Forma Button: Forma's
 *   Button always renders a <button>, and navigation must stay a link.
 * - PageState is a whole-page empty / not-found / failure state. Forma's
 *   EmptyState and ErrorState always title themselves with an <h2>; a page
 *   whose only content is the state needs its <h1>. It reuses Forma's
 *   state classes, so it looks the same.
 */
export {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  IconButton,
  OfflineBanner,
  Select,
  Skeleton,
  ToastProvider,
  useToast
} from '@forma/ui';

type ButtonLinkProps = Pick<LinkProps, 'to'> & {
  variant?: ButtonVariant;
  size?: Size;
  iconStart?: React.ReactNode;
  iconEnd?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
};

/** A router link styled as a Forma Button (same classes and data attributes). */
export const ButtonLink: React.FC<ButtonLinkProps> = ({
  variant = 'primary',
  size = 'md',
  iconStart,
  iconEnd,
  className,
  to,
  children
}) => (
  <Link
    to={to}
    className={['forma-button', 'forma-focusable', className].filter(Boolean).join(' ')}
    data-variant={variant}
    data-size={size}
  >
    {iconStart && (
      <span className="forma-button-icon" aria-hidden="true">
        {iconStart}
      </span>
    )}
    <span className="forma-button-label">{children}</span>
    {iconEnd && (
      <span className="forma-button-icon" aria-hidden="true">
        {iconEnd}
      </span>
    )}
  </Link>
);

interface PageStateProps {
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  /** warning: what was asked for does not exist; danger: it failed to load (announced). */
  tone?: 'neutral' | 'warning' | 'danger';
}

/** A state that is the whole page: Forma's state layout titled with the page's <h1>. */
export const PageState: React.FC<PageStateProps> = ({ title, description, action, tone = 'neutral' }) => (
  <section
    className="forma-state page-state"
    data-kind={tone === 'danger' ? 'error' : 'empty'}
    data-tone={tone}
    role={tone === 'danger' ? 'alert' : undefined}
  >
    <h1 className="forma-state-title">{title}</h1>
    {description && <p className="forma-state-description">{description}</p>}
    {action && <div className="forma-state-action">{action}</div>}
  </section>
);

/** Visually hidden text for screen readers. */
export const VisuallyHidden: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="visually-hidden">{children}</span>
);
