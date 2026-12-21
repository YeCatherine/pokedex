import React, { useEffect } from 'react';
import { EVENTS, useJoyride, type Step, type TooltipRenderProps } from 'react-joyride';
import { DEMO_DATA } from '../../config';
import { TOUR_TEXT, tourSteps, type TourStepConfig } from './steps';

/**
 * The guided tour (react-joyride), loaded only by the static demo and only
 * when it runs. Mounted = running: it starts at the first step and calls
 * onEnd when it is finished or skipped (Skip tour, or Escape anywhere).
 * Focus moves into each popup (its primary button) and stays there until
 * the step changes; the popup is an alertdialog named by its title and
 * described by its text.
 */

/** The first visible match of the selectors (the header nav on wide screens, the bottom bar on phones). */
const firstVisible = (selectors: string[]) => (): HTMLElement | null => {
  for (const selector of selectors) {
    for (const element of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
      if (element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden') return element;
    }
  }
  return null;
};

export const toJoyrideSteps = (steps: TourStepConfig[]): Step[] =>
  steps.map((step) => ({
    id: step.id,
    target: step.targets.length ? firstVisible(step.targets) : 'body',
    placement: step.placement ?? 'auto',
    title: step.title,
    content: step.body,
    data: step
  }));

const buttonClass = 'forma-button forma-focusable demo-tour__button';

/** The popup, in Forma's look: progress, title, text, an optional link, then Skip / Back / Next. */
const TourTooltip: React.FC<TooltipRenderProps> = ({
  index,
  size,
  isLastStep,
  step,
  backProps,
  primaryProps,
  skipProps,
  tooltipProps
}) => {
  const config = step.data as TourStepConfig;
  const id = `demo-tour-${config.id}`;
  return (
    <div
      {...tooltipProps}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      lang="en"
      className="demo-tour"
      data-step={config.id}
    >
      <p className="demo-tour__progress">{TOUR_TEXT.progress(index + 1, size)}</p>
      <h2 id={`${id}-title`} className="demo-tour__title">
        {config.title}
      </h2>
      <p id={`${id}-body`} className="demo-tour__body">
        {config.body}
      </p>
      {config.link && (
        <p className="demo-tour__link">
          <a href={config.link.href} target="_blank" rel="noreferrer">
            {config.link.label}
            <span className="visually-hidden"> {TOUR_TEXT.opensInNewTab}</span>
          </a>
        </p>
      )}
      <div className="demo-tour__actions">
        {!isLastStep && (
          <button type="button" className={buttonClass} data-variant="ghost" data-size="sm" {...skipProps}>
            {TOUR_TEXT.skip}
          </button>
        )}
        <span className="demo-tour__spacer" />
        {index > 0 && (
          <button type="button" className={buttonClass} data-variant="secondary" data-size="sm" {...backProps}>
            {TOUR_TEXT.back}
          </button>
        )}
        <button type="button" className={buttonClass} data-size="sm" {...primaryProps}>
          {isLastStep ? TOUR_TEXT.last : TOUR_TEXT.next}
        </button>
      </div>
    </div>
  );
};

const STEPS = toJoyrideSteps(tourSteps(DEMO_DATA));

const DemoTour: React.FC<{ onEnd: () => void }> = ({ onEnd }) => {
  const { controls, Tour } = useJoyride({
    steps: STEPS,
    run: true,
    continuous: true,
    scrollToFirstStep: true,
    tooltipComponent: TourTooltip,
    // Button names match their visible text (WCAG 2.5.3, label in name).
    locale: {
      back: TOUR_TEXT.back,
      close: TOUR_TEXT.close,
      last: TOUR_TEXT.last,
      next: TOUR_TEXT.next,
      skip: TOUR_TEXT.skip
    },
    options: {
      skipBeacon: true,
      // Escape skips the whole tour (below); a stray click on the backdrop does nothing.
      dismissKeyAction: false,
      overlayClickAction: false,
      buttons: ['back', 'skip', 'primary'],
      zIndex: 1200,
      width: 360,
      offset: 12,
      spotlightPadding: 6,
      spotlightRadius: 12,
      scrollOffset: 96,
      targetWaitTimeout: 5000,
      overlayColor: 'rgb(0 0 0 / 0.55)',
      arrowColor: 'var(--forma-color-surface-raised)',
      backgroundColor: 'var(--forma-color-surface-raised)',
      textColor: 'var(--forma-color-text)',
      primaryColor: 'var(--forma-color-accent)'
    },
    onEvent: (data) => {
      if (data.type === EVENTS.TOUR_END) onEnd();
    }
  });

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      controls.skip('button_skip');
    };
    document.addEventListener('keydown', escape, true);
    return () => document.removeEventListener('keydown', escape, true);
  }, [controls]);

  return Tour;
};

export default DemoTour;
