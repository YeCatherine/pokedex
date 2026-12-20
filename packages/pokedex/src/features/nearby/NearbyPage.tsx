import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CATCH_DROP,
  DataError,
  DataErrorKind,
  DROPS_NEARBY,
  DropsNearbyQuery,
  describeDataError,
  fieldError,
  graphqlRequest,
  parseLatLng,
  toDataError
} from '@pokedex/core';
import { Button } from '../../Components/UI/kit';
import { GRAPHQL_URL, SPRITE_BASE_URL } from '../../config';
import useCollection from '../../Hooks/useCollection';
import { REASON_TEXT, deviceToken, distanceText, timeLeftText } from './format';
import { geoText, useGeolocation } from './geolocation';
import { DEFAULT_PLACE, GEOCODER_URL, TILE_URL } from './nearbyConfig';
import type { LatLng, MapDrop } from './NearbyMap';
import { createGeocoder, PlaceHit } from './nominatim';
import { loadLastPlace, Place, saveLastPlace } from './place';
import PlaceSearch from './PlaceSearch';
import './nearby.css';

/** Leaflet and its CSS load with the map, not with the app. */
const NearbyMap = React.lazy(() => import('./NearbyMap'));

const geocoder = createGeocoder({ baseUrl: GEOCODER_URL });

type Nearby = DropsNearbyQuery['dropsNearby'];
type Drop = Nearby['drops'][number];
type ListState =
  | { status: 'idle' | 'loading' }
  | { status: 'done'; data: Nearby }
  | { status: 'error'; kind: DataErrorKind; message: string };

/** API codes for "the drops service did not answer". */
const DROPS_DOWN = new Set(['DROPS_UNAVAILABLE', 'DROPS_TIMEOUT']);
const UNREACHABLE: DataErrorKind[] = ['network', 'unavailable', 'timeout'];

const dropsErrorText = (kind: DataErrorKind): string =>
  UNREACHABLE.includes(kind)
    ? 'The drops service can’t be reached right now. The map and place search still work.'
    : describeDataError(kind);

const whereText = (place: Place): string => {
  switch (place.source) {
    case 'default':
    case 'saved':
      return `Showing drops around ${place.label} — use your location or search a place.`;
    case 'device':
      return 'Showing drops around your location.';
    case 'map':
      return 'Showing drops around the point you picked on the map.';
    case 'typed':
      return 'Showing drops around the typed location.';
    default:
      return `Showing drops around ${place.label}.`;
  }
};

const dropLabel = (drop: Drop, now: number) =>
  `${drop.species}, ${distanceText(drop.distanceM)} ${drop.direction}, ${timeLeftText(drop.expiresAt - now)}`;

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

/** If the map chunk cannot load (offline before it was cached), the list still works. */
class MapBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p className="nearby-map__fallback">The map could not load. The list of drops still works.</p>
    ) : (
      this.props.children
    );
  }
}

/**
 * Drops nearby: what dropped around a place, on an OpenStreetMap map and in
 * a list (the list is the primary, accessible view), with a Catch button
 * when you are close enough. The page starts at a default place without
 * asking for anything; your location is used only after you press the
 * button, or you search a place, pick one on the map or type coordinates.
 */
const NearbyPage: React.FC = () => {
  const [place, setPlace] = useState<Place>(() => loadLastPlace() ?? DEFAULT_PLACE);
  const [list, setList] = useState<ListState>({ status: 'idle' });
  const [fitKey, setFitKey] = useState(0);
  const [selectedId, setSelectedId] = useState<string>();
  const [announce, setAnnounce] = useState('');
  const [typed, setTyped] = useState({ lat: '', lng: '' });
  const [typedError, setTypedError] = useState('');
  const [busy, setBusy] = useState<string>();
  const { isCaptured, toggle } = useCollection();
  const mapCentre = useRef<LatLng>();
  /** Bumped by every list load and catch: a slow list must not overwrite a newer catch message. */
  const latest = useRef(0);
  const inflight = useRef<AbortController>();

  const load = useCallback((at: Place) => {
    const mine = ++latest.current;
    inflight.current?.abort();
    const ctl = new AbortController();
    inflight.current = ctl;
    setList({ status: 'loading' });
    setSelectedId(undefined);
    graphqlRequest(GRAPHQL_URL, DROPS_NEARBY, { lat: at.lat, lng: at.lng }, { signal: ctl.signal })
      .then(({ data, errors }) => {
        if (!data?.dropsNearby) {
          const first = errors[0] ?? { message: 'No answer' };
          throw DROPS_DOWN.has(first.extensions?.code ?? '')
            ? new DataError('unavailable', first.message)
            : fieldError(first);
        }
        if (ctl.signal.aborted) return;
        setList({ status: 'done', data: data.dropsNearby });
        setFitKey((k) => k + 1);
        const n = data.dropsNearby.drops.length;
        if (mine === latest.current) setAnnounce(n ? `${n} creatures nearby` : 'Nothing nearby right now');
      })
      .catch((error: unknown) => {
        if (ctl.signal.aborted) return;
        const kind = toDataError(error).kind;
        setList({ status: 'error', kind, message: dropsErrorText(kind) });
        if (mine === latest.current) setAnnounce('');
      });
  }, []);

  const choose = useCallback(
    (next: Place) => {
      setPlace(next);
      saveLastPlace(next);
      load(next);
    },
    [load]
  );

  useEffect(() => {
    load(place);
    return () => inflight.current?.abort();
    // Load once for the starting place; later places load through choose().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const geo = useGeolocation({
    onFix: (fix) => choose({ lat: fix.lat, lng: fix.lng, label: 'your location', source: 'device' }),
    watch: place.source === 'device'
  });
  const geoStatus = geo.state.status === 'granted' && place.source !== 'device' ? '' : geoText(geo.state);

  const pickOnMap = useCallback(
    (at: LatLng) => choose({ ...at, label: 'the point you picked', source: 'map' }),
    [choose]
  );
  const onCentre = useCallback((at: LatLng) => {
    mapCentre.current = at;
  }, []);
  const onChoosePlace = useCallback(
    (hit: PlaceHit) => choose({ lat: hit.lat, lng: hit.lng, label: hit.label, source: 'search' }),
    [choose]
  );

  const selectFromMap = useCallback((id: string) => {
    setSelectedId(id);
    document
      .getElementById(`nearby-drop-${id}`)
      ?.scrollIntoView?.({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, []);

  const submitTyped = (event: React.FormEvent) => {
    event.preventDefault();
    const at = parseLatLng(typed.lat, typed.lng);
    if (!at) {
      setTypedError('Latitude must be between -90 and 90, longitude between -180 and 180.');
      return;
    }
    setTypedError('');
    choose({ ...at, label: 'the typed location', source: 'typed' });
  };

  const catchOne = async (drop: Drop) => {
    latest.current += 1;
    setBusy(drop.id);
    try {
      const { data, errors } = await graphqlRequest(GRAPHQL_URL, CATCH_DROP, {
        dropId: drop.id,
        lat: place.lat,
        lng: place.lng,
        device: deviceToken()
      });
      const result = data?.catchDrop;
      if (!result) throw fieldError(errors[0]);
      if (result.caught && result.species) {
        if (!isCaptured(result.species)) toggle({ name: result.species, id: result.speciesId ?? undefined });
        setAnnounce(`Caught ${result.species}! It is in your collection.`);
      } else {
        setAnnounce(REASON_TEXT[result.reason ?? ''] ?? 'That did not work. Try again.');
      }
    } catch (error) {
      setAnnounce(describeDataError(toDataError(error).kind));
    } finally {
      setBusy(undefined);
    }
  };

  const data = list.status === 'done' ? list.data : undefined;
  const mapDrops = useMemo<MapDrop[]>(
    () => (data ? data.drops.map((d) => ({ id: d.id, lat: d.lat, lng: d.lng, label: dropLabel(d, data.now) })) : []),
    [data]
  );

  return (
    <div className="page nearby-page">
      <div className="page-heading">
        <h1>Drops nearby</h1>
      </div>
      <p className="nearby-intro">
        Creatures drop around every place for 15 minutes at a time. Get within 40 m of one to catch it.
      </p>

      <section className="nearby-controls" aria-label="Choose a place">
        <PlaceSearch geocoder={geocoder} onChoose={onChoosePlace} />
        <div className="nearby-actions">
          <Button variant="primary" onPress={geo.locate}>
            Use my location
          </Button>
          <Button variant="secondary" onPress={() => pickOnMap(mapCentre.current ?? place)}>
            Use map centre
          </Button>
        </div>
        <p className="nearby-geo-status" role="status" data-status={geo.state.status}>
          {geoStatus}
        </p>
        <details className="nearby-coords">
          <summary>Enter coordinates</summary>
          <form className="nearby-typed" onSubmit={submitTyped} aria-label="Type a location">
            <label>
              Latitude
              <input
                className="forma-input"
                inputMode="decimal"
                value={typed.lat}
                onChange={(e) => setTyped({ ...typed, lat: e.target.value })}
              />
            </label>
            <label>
              Longitude
              <input
                className="forma-input"
                inputMode="decimal"
                value={typed.lng}
                onChange={(e) => setTyped({ ...typed, lng: e.target.value })}
              />
            </label>
            <button type="submit" className="forma-button forma-focusable" data-variant="secondary" data-size="md">
              Show drops here
            </button>
            <p className="nearby-typed__error" role="status">
              {typedError}
            </p>
          </form>
        </details>
      </section>

      <p className="nearby-meta">
        {whereText(place)}{' '}
        <button type="button" className="nearby-refresh" onClick={() => load(place)}>
          Refresh
        </button>
      </p>

      <div className="nearby-layout">
        <div className="nearby-map">
          <MapBoundary>
            <Suspense fallback={<div className="nearby-map__canvas nearby-map__loading">Loading the map…</div>}>
              <NearbyMap
                center={place}
                drops={mapDrops}
                fitKey={fitKey}
                selectedId={selectedId}
                onSelect={selectFromMap}
                onPick={pickOnMap}
                onCentre={onCentre}
                tileUrl={TILE_URL}
              />
            </Suspense>
          </MapBoundary>
        </div>

        <section className="nearby-results" aria-label="Drops">
          <p className="ask-status" role="status" aria-live="polite">
            {announce}
          </p>
          {list.status === 'error' && (
            <div className="nearby-error" role="alert">
              <p>{list.message}</p>
              <Button variant="secondary" size="sm" onPress={() => load(place)}>
                Retry
              </Button>
            </div>
          )}
          {list.status === 'loading' && <p className="nearby-loading">Looking around…</p>}
          {data && data.drops.length === 0 && (
            <p className="nearby-empty">No creatures around here right now. New ones drop every 15 minutes.</p>
          )}
          {data && data.drops.length > 0 && (
            <ul className="nearby-list" aria-label="Creatures nearby">
              {data.drops.map((drop) => {
                const selected = drop.id === selectedId;
                return (
                  <li
                    key={drop.id}
                    id={`nearby-drop-${drop.id}`}
                    className={`nearby-drop${selected ? ' is-selected' : ''}`}
                  >
                    <img
                      src={`${SPRITE_BASE_URL}/${drop.speciesId}.png`}
                      alt=""
                      width={56}
                      height={56}
                      loading="lazy"
                    />
                    <div className="nearby-drop__body">
                      <Link className="nearby-drop__name" to={`/pokemon/${drop.species}`}>
                        {drop.species}
                      </Link>
                      <span>
                        {distanceText(drop.distanceM)} {drop.direction} · {timeLeftText(drop.expiresAt - data.now)}
                      </span>
                      <button
                        type="button"
                        className="nearby-show"
                        aria-pressed={selected}
                        onClick={() => setSelectedId(selected ? undefined : drop.id)}
                      >
                        Show <span className="visually-hidden">{drop.species} </span>on map
                      </button>
                    </div>
                    {drop.inRange ? (
                      <Button
                        variant="secondary"
                        onPress={() => catchOne(drop)}
                        disabled={busy === drop.id}
                        aria-label={`Catch ${drop.species}`}
                      >
                        Catch
                      </Button>
                    ) : (
                      <span className="nearby-drop__hint">Walk closer to catch</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <div className="nearby-privacy">
        <h2>Your location and privacy</h2>
        <p>
          Your location is sent only with drops requests, to find drops and check catches, and it is not stored on the
          server. This device remembers your last place, rounded to about 100 m. Map tiles come from OpenStreetMap,
          which sees the map area you view. Place search sends only the text you type to OpenStreetMap Nominatim.
        </p>
      </div>
    </div>
  );
};

export default NearbyPage;
