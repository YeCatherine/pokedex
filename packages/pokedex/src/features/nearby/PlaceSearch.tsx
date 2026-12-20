import React, { useEffect, useId, useState } from 'react';
import { Geocoder, MIN_QUERY_LENGTH, PlaceHit, usePlaceSearch } from './nominatim';

interface Props {
  geocoder: Geocoder;
  onChoose: (hit: PlaceHit) => void;
}

/**
 * "Search for a place": an editable combobox with a list popup (ARIA 1.2).
 * Arrow keys move through the places, Enter chooses, Escape closes the list
 * (and clears the text when it is already closed). Focus stays in the input;
 * the active place is pointed to with aria-activedescendant.
 */
const PlaceSearch: React.FC<Props> = ({ geocoder, onChoose }) => {
  const id = useId();
  const listId = `${id}-places`;
  const hintId = `${id}-hint`;
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<string>();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const search = usePlaceSearch(text, geocoder, chosen);
  const hits = search.status === 'done' ? search.hits : [];
  const expanded = open && hits.length > 0;

  useEffect(() => {
    setActive(-1);
    if (search.status === 'done') setOpen(true);
  }, [search]);

  const choose = (hit: PlaceHit) => {
    setChosen(hit.label);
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
        if (!expanded) return;
        event.preventDefault();
        choose(hits[active >= 0 ? active : 0]);
        return;
      case 'Escape':
        if (expanded) {
          event.preventDefault();
          setOpen(false);
          setActive(-1);
        } else if (text) {
          event.preventDefault();
          setText('');
          setChosen(undefined);
        }
        return;
      default:
    }
  };

  const hint = (() => {
    const q = text.trim();
    if (!q || (chosen !== undefined && q === chosen.trim())) return '';
    if (q.length < MIN_QUERY_LENGTH) return `Type at least ${MIN_QUERY_LENGTH} letters.`;
    switch (search.status) {
      case 'searching':
        return 'Searching…';
      case 'error':
        return 'Place search is not available right now. Try again in a moment, or use your location.';
      case 'done':
        return search.hits.length
          ? `${search.hits.length} ${search.hits.length === 1 ? 'place' : 'places'} found. Use the arrow keys to pick one.`
          : 'No places found. Try another name.';
      default:
        return '';
    }
  })();

  return (
    <div className="nearby-search">
      <label htmlFor={id} className="nearby-search__label">
        Search for a place
      </label>
      <input
        id={id}
        className="forma-input nearby-search__input"
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        placeholder="A street, station or city"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-describedby={hintId}
        aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setChosen(undefined);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setOpen(false)}
        onFocus={() => hits.length && setOpen(true)}
      />
      <ul id={listId} role="listbox" aria-label="Places" className="nearby-search__list" hidden={!expanded}>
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
