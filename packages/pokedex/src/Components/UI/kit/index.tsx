import React from 'react';
import { Link, LinkProps } from 'react-router-dom';

/**
 * Local stand-ins for the Forma components the Pokédex uses. Props follow
 * the Forma component contract (Button, Chip, Card, EmptyState, Skeleton),
 * and styles come only from --forma-* tokens, so adopting @forma/ui (P07)
 * swaps these imports without restructuring the pages.
 */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

const buttonClass = (variant: ButtonVariant, size: ButtonSize, className?: string) =>
  ['ui-button', `ui-button--${variant}`, `ui-button--${size}`, className].filter(Boolean).join(' ');

interface ButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  iconStart?: React.ReactNode;
  iconEnd?: React.ReactNode;
  onPress?: () => void;
  className?: string;
  children: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({ variant = 'primary', size = 'md', disabled, iconStart, iconEnd, onPress, className, children }) => (
  <button type="button" className={buttonClass(variant, size, className)} disabled={disabled} onClick={onPress}>
    {iconStart}
    <span>{children}</span>
    {iconEnd}
  </button>
);

/** A router link styled as a Button. */
export const ButtonLink: React.FC<Omit<ButtonProps, 'onPress' | 'disabled'> & Pick<LinkProps, 'to'>> = ({
  variant = 'primary',
  size = 'md',
  iconStart,
  iconEnd,
  className,
  to,
  children
}) => (
  <Link to={to} className={buttonClass(variant, size, className)}>
    {iconStart}
    <span>{children}</span>
    {iconEnd}
  </Link>
);

interface ChipProps {
  label: string;
  selected?: boolean;
  icon?: React.ReactNode;
  onPress?: () => void;
  className?: string;
  style?: React.CSSProperties;
}

export const Chip: React.FC<ChipProps> = ({ label, selected, icon, onPress, className, style }) => {
  const classes = ['ui-chip', selected && 'ui-chip--selected', className].filter(Boolean).join(' ');
  if (onPress) {
    return (
      <button type="button" className={classes} style={style} aria-pressed={!!selected} onClick={onPress}>
        {icon}
        {label}
      </button>
    );
  }
  return (
    <span className={classes} style={style}>
      {icon}
      {label}
    </span>
  );
};

interface CardProps {
  as?: 'div' | 'article' | 'section' | 'li';
  interactive?: boolean;
  className?: string;
  children: React.ReactNode;
}

export const Card: React.FC<CardProps> = ({ as: Tag = 'div', interactive, className, children }) => (
  <Tag className={['ui-card', interactive && 'ui-card--interactive', className].filter(Boolean).join(' ')}>{children}</Tag>
);

interface StateProps {
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  /** Heading level; 1 when the state is the whole page. */
  level?: 1 | 2;
  className?: string;
  tone?: 'neutral' | 'warning' | 'danger';
  children?: React.ReactNode;
}

export const EmptyState: React.FC<StateProps> = ({ title, description, action, level = 2, className, tone = 'neutral', children }) => {
  const Heading = level === 1 ? 'h1' : 'h2';
  return (
    <div className={['ui-state', `ui-state--${tone}`, className].filter(Boolean).join(' ')} role={tone === 'danger' ? 'alert' : undefined}>
      <Heading className="ui-state__title">{title}</Heading>
      {description && <p className="ui-state__description">{description}</p>}
      {children}
      {action && <div className="ui-state__action">{action}</div>}
    </div>
  );
};

export const Skeleton: React.FC<{ width?: string | number; height?: string | number; radius?: string; className?: string }> = ({
  width = '100%',
  height = '1em',
  radius,
  className
}) => <span aria-hidden="true" className={['ui-skeleton', className].filter(Boolean).join(' ')} style={{ width, height, borderRadius: radius }}/>;

/** Visually hidden text for screen readers. */
export const VisuallyHidden: React.FC<{ children: React.ReactNode }> = ({ children }) => <span className="visually-hidden">{children}</span>;
