import React, {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { compareWords, type CompareT } from './useCompareWords';

/** Height of one option row in px; the list is virtualised on this fixed height. */
export const ROW_HEIGHT = 44;
/** Rows visible at once; the list's height is this many rows. */
const VISIBLE_ROWS = 8;
/** Extra rows rendered above and below the visible ones, so fast scrolling never shows a gap. */
const OVERSCAN = 4;

export interface SpeciesPickerHandle {
  /** Moves focus to the field and opens the list (used by the empty slots). */
  open: () => void;
}

interface SpeciesPickerProps {
  label: string;
  hint: string;
  /** The host's words (see contracts/compare translate); English without it. */
  t?: CompareT;
  options: string[];
  /** Small picture for a species; none shows a neutral dot. */
  imageFor?: (name: string) => string | undefined;
  disabled?: boolean;
  onPick: (name: string) => void;
}

const OptionImage: React.FC<{ src?: string }> = ({ src }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return <span className="species-option__dot" aria-hidden="true" />;
  return (
    <img
      className="species-option__img"
      src={src}
      alt=""
      width={32}
      height={32}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
};

/**
 * A searchable species picker (ARIA 1.2 combobox with a listbox): type to
 * filter, arrows / Page Up / Page Down to move, Enter to pick, Escape to
 * close. Only the rows in view are in the DOM, so a catalogue of a
 * thousand species stays light; each option carries aria-setsize and
 * aria-posinset so screen readers still hear "12 of 1025".
 */
const SpeciesPicker = forwardRef<SpeciesPickerHandle, SpeciesPickerProps>(
  ({ label, hint, options, imageFor, disabled = false, onPick, t = compareWords(undefined) }, ref) => {
    const id = useId();
    const inputId = `${id}-input`;
    const listId = `${id}-list`;
    const hintId = `${id}-hint`;
    const input = useRef<HTMLInputElement>(null);
    const list = useRef<HTMLDivElement>(null);
    const [query, setQuery] = useState('');
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(0);
    const [scrollTop, setScrollTop] = useState(0);
    /** The list's scroll offset as last set or seen, for reveal() between renders. */
    const scrollTopRef = useRef(0);

    const matches = useMemo(() => {
      const q = query.trim().toLowerCase();
      return q ? options.filter((name) => name.includes(q)) : options;
    }, [options, query]);

    useImperativeHandle(ref, () => ({
      open: () => {
        if (disabled) return;
        input.current?.focus();
        setOpen(true);
      }
    }));

    useEffect(() => {
      setActive(0);
      setScrollTop(0);
      scrollTopRef.current = 0;
      if (list.current) list.current.scrollTop = 0;
    }, [query]);

    useEffect(() => {
      if (disabled) setOpen(false);
    }, [disabled]);

    /** The scroll offset that keeps row `index` inside the visible window. */
    const scrollFor = (index: number) => {
      const top = index * ROW_HEIGHT;
      const view = VISIBLE_ROWS * ROW_HEIGHT;
      const current = scrollTopRef.current;
      if (top < current) return top;
      if (top + ROW_HEIGHT > current + view) return top + ROW_HEIGHT - view;
      return current;
    };

    const move = (to: number) => {
      if (!matches.length) return;
      const next = Math.max(0, Math.min(matches.length - 1, to));
      // The window moves in the same render as the active row, so
      // aria-activedescendant never names a row that is not in the DOM yet.
      const top = scrollFor(next);
      scrollTopRef.current = top;
      setScrollTop(top);
      setActive(next);
      setOpen(true);
    };

    const pick = (name: string) => {
      onPick(name);
      setQuery('');
      setOpen(false);
    };

    const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
      switch (event.key) {
        case 'ArrowDown':
          event.preventDefault();
          move(open ? active + 1 : active);
          break;
        case 'ArrowUp':
          event.preventDefault();
          move(open ? active - 1 : active);
          break;
        case 'PageDown':
          event.preventDefault();
          move(active + VISIBLE_ROWS);
          break;
        case 'PageUp':
          event.preventDefault();
          move(active - VISIBLE_ROWS);
          break;
        case 'Enter':
          if (open && matches[active]) {
            event.preventDefault();
            pick(matches[active]);
          }
          break;
        case 'Escape':
          if (open) {
            event.preventDefault();
            setOpen(false);
          } else if (query) {
            event.preventDefault();
            setQuery('');
          }
          break;
        case 'Tab':
          setOpen(false);
          break;
        default:
      }
    };

    const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
    const last = Math.min(matches.length, first + VISIBLE_ROWS + 2 * OVERSCAN);
    const visible = open ? matches.slice(first, last) : [];
    const optionId = (index: number) => `${id}-option-${index}`;
    const expanded = open && matches.length > 0;

    // The list's own scroll follows the window once it is shown (a hidden list cannot scroll).
    useLayoutEffect(() => {
      const el = list.current;
      if (el && expanded && el.scrollTop !== scrollTop) el.scrollTop = scrollTop;
    }, [expanded, scrollTop]);

    return (
      <div className="species-picker">
        <label className="forma-field-label" htmlFor={inputId}>
          {label}
        </label>
        <div className="species-picker__control">
          <input
            ref={input}
            id={inputId}
            className="forma-input species-picker__input"
            type="text"
            role="combobox"
            autoComplete="off"
            spellCheck={false}
            placeholder={t('compare.search')}
            aria-autocomplete="list"
            aria-expanded={expanded}
            aria-controls={listId}
            aria-describedby={hintId}
            aria-activedescendant={expanded ? optionId(active) : undefined}
            value={query}
            disabled={disabled}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
            }}
            onClick={() => setOpen(true)}
            onKeyDown={onKeyDown}
            onBlur={() => setOpen(false)}
          />
          <div
            ref={list}
            id={listId}
            role="listbox"
            aria-label={label}
            tabIndex={-1}
            className="species-picker__list"
            hidden={!expanded}
            style={{ maxHeight: VISIBLE_ROWS * ROW_HEIGHT }}
            onScroll={(event) => {
              scrollTopRef.current = event.currentTarget.scrollTop;
              setScrollTop(event.currentTarget.scrollTop);
            }}
            // Keeps focus in the field while the mouse picks.
            onMouseDown={(event) => event.preventDefault()}
          >
            <div style={{ height: matches.length * ROW_HEIGHT, position: 'relative' }}>
              {visible.map((name, offset) => {
                const index = first + offset;
                return (
                  // Focus stays in the combobox (aria-activedescendant); the keyboard
                  // drives options from there, so options take only pointer events.
                  // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
                  <div
                    key={name}
                    id={optionId(index)}
                    role="option"
                    aria-selected={index === active}
                    aria-setsize={matches.length}
                    aria-posinset={index + 1}
                    className="species-option"
                    style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT }}
                    onMouseMove={() => setActive(index)}
                    onClick={() => pick(name)}
                  >
                    <OptionImage src={imageFor?.(name)} />
                    <span className="species-option__name">{name}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <p id={hintId} className="forma-field-hint">
          {hint}
        </p>
        <p className="visually-hidden" aria-live="polite">
          {open && query.trim()
            ? matches.length
              ? t(matches.length === 1 ? 'compare.found.one' : 'compare.found.other', { count: matches.length })
              : t('compare.noMatch')
            : ''}
        </p>
        {open && query.trim() && !matches.length && (
          <p className="species-picker__empty">{t('compare.noMatchQuery', { q: query.trim() })}</p>
        )}
      </div>
    );
  }
);

SpeciesPicker.displayName = 'SpeciesPicker';

export default SpeciesPicker;
