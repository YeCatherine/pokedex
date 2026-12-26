import React, { useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { Geocoder, MIN_QUERY_LENGTH, PlaceHit, usePlaceSearch } from './nominatim';

interface Props {
  geocoder: Geocoder;
  onChoose: (hit: PlaceHit) => void;
}

/**
 * "Search for a place": an editable combobox with a list popup (ARIA 1.2).
 * Enter (or the Search button) searches: Nominatim's usage policy forbids
 * search-as-you-type, so typing alone sends nothing. Arrow keys move through
 * the places found, Enter chooses, Escape closes the list (and clears the
 * text when it is already closed). Focus stays in the input; the active
 * place is pointed to with aria-activedescendant.
 */
const PlaceSearch: React.FC<Props> = ({ geocoder, onChoose }) => {
  const { t, plural } = useI18n();
  const id = useId();
  const listId = `${id}-places`;
  const hintId = `${id}-hint`;
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const { state: search, submit, clear } = usePlaceSearch(geocoder);
  const hits = search.status === 'done' ? search.hits : [];
  const expanded = open && hits.length > 0;

  useEffect(() => {
    setActive(-1);
    if (search.status === 'done') setOpen(true);
  }, [search]);

  const choose = (hit: PlaceHit) => {
    clear();
    setText(hit.label);
    setOpen(false);
    setActive(-1);
    onChoose(hit);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        if (!hits.length) return;
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setOpen(true);
        setActive((i) => (!expanded ? (step > 0 ? 0 : hits.length - 1) : (i + step + hits.length) % hits.length));
        return;
      }
      case 'Enter':
        event.preventDefault();
        if (expanded) choose(hits[active >= 0 ? active : 0]);
        else submit(text);
        return;
      case 'Escape':
        if (expanded) {
          event.preventDefault();
          setOpen(false);
          setActive(-1);
        } else if (text) {
          event.preventDefault();
          setText('');
          clear();
        }
        return;
      default:
    }
  };

  const hint = (() => {
    switch (search.status) {
      case 'short':
        return t('place.tooShort', { count: MIN_QUERY_LENGTH });
      case 'searching':
        return t('place.searching');
      case 'error':
        return t('place.error');
      case 'done':
        return search.hits.length ? plural('place.found', search.hits.length) : t('place.none');
      default:
        return '';
    }
  })();

  return (
    <div className="nearby-search">
      <label htmlFor={id} className="nearby-search__label">
        {t('place.label')}
      </label>
      <div className="nearby-search__row">
        <input
          ref={input}
          id={id}
          className="forma-input nearby-search__input"
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          placeholder={t('place.placeholder')}
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-describedby={hintId}
          aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            // Places found for other text no longer apply; nothing is searched until Enter.
            if (search.status !== 'idle') clear();
          }}
          onKeyDown={onKeyDown}
          onBlur={() => setOpen(false)}
          onFocus={() => hits.length && setOpen(true)}
        />
        <button
          type="button"
          className="forma-button forma-focusable"
          data-variant="secondary"
          data-size="md"
          onClick={() => {
            submit(text);
            // Back to the input, where the arrow keys move through the places found.
            input.current?.focus();
          }}
        >
          {t('place.submit')}
        </button>
      </div>
      <ul id={listId} role="listbox" aria-label={t('place.list')} className="nearby-search__list" hidden={!expanded}>
        {hits.map((hit, i) => (
          // Keyboard choice happens in the combobox input (aria-activedescendant); the click is for pointers.
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events
          <li
            key={hit.id}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            className="nearby-search__option"
            // Keep focus in the input while the pointer picks an option.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(hit)}
          >
            {hit.label}
          </li>
        ))}
      </ul>
      <p id={hintId} className="nearby-search__hint" aria-live="polite">
        {hint}
      </p>
    </div>
  );
};

export default PlaceSearch;
