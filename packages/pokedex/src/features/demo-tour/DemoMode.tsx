import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { DEMO_DATA } from '../../config';
import { README_URL, TOUR_DONE, TOUR_STORAGE_KEY, TOUR_TEXT, demoNote, tourStart, withoutTourParam } from './steps';
import './demo-tour.css';

/** react-joyride and the steps load only when the tour runs. */
const DemoTour = lazy(() => import('./DemoTour'));

const note = demoNote(DEMO_DATA);

const remembered = (): string | null => {
  try {
    return window.localStorage.getItem(TOUR_STORAGE_KEY);
  } catch {
    return null;
  }
};

const remember = () => {
  try {
    window.localStorage.setItem(TOUR_STORAGE_KEY, TOUR_DONE);
  } catch {
    // Storage blocked: the tour may open again on the next visit.
  }
};

/**
 * The static demo's chrome (VITE_DEMO_TOUR=1 builds only): a "Static demo"
 * note under the header saying what works here, with a link to the README
 * and "Take the tour"; and the guided tour, which opens by itself on the
 * first visit to Explore in this browser, or with ?tour=1 on any page.
 */
const DemoMode: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [run, setRun] = useState(0);
  const running = run > 0;
  const takeTourButton = useRef<HTMLButtonElement>(null);
  /** Ended in this page's life: never reopens by itself, even when storage cannot remember it. */
  const ended = useRef(false);

  useEffect(() => {
    if (running) return;
    const start = tourStart({
      pathname: location.pathname,
      search: location.search,
      remembered: ended.current ? TOUR_DONE : remembered()
    });
    if (!start) return;
    // The steps point at Explore; ?tour=1 is dropped so a reload does not start it again.
    if (start === 'forced') navigate({ pathname: '/', search: withoutTourParam(location.search) }, { replace: true });
    setRun((n) => n + 1);
  }, [location.pathname, location.search, navigate, running]);

  const takeTour = () => {
    if (location.pathname !== '/') navigate('/');
    setRun((n) => n + 1);
  };

  const end = useCallback(() => {
    ended.current = true;
    remember();
    setRun(0);
    // Focus was in the popup, which is gone: put it where the tour can be taken again.
    window.setTimeout(() => takeTourButton.current?.focus(), 0);
  }, []);

  return (
    <>
      <aside className="demo-note" aria-label={TOUR_TEXT.noteLabel} lang="en">
        <span className="demo-note__badge">{note.badge}</span>
        <p className="demo-note__text">
          {note.body}{' '}
          <a href={README_URL} target="_blank" rel="noreferrer">
            {TOUR_TEXT.noteLink}
            <span className="visually-hidden"> {TOUR_TEXT.opensInNewTab}</span>
          </a>
        </p>
        <button
          ref={takeTourButton}
          type="button"
          className="forma-button forma-focusable demo-note__tour"
          data-variant="secondary"
          data-size="sm"
          onClick={takeTour}
        >
          {TOUR_TEXT.takeTour}
        </button>
      </aside>
      {running && (
        <Suspense fallback={null}>
          <DemoTour key={run} onEnd={end} />
        </Suspense>
      )}
    </>
  );
};

export default DemoMode;
