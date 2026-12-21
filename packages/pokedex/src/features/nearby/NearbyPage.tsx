import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CATCH_DROP,
  DataError,
  DataErrorKind,
  DROPS_NEARBY,
  DropsNearbyQuery,
  fieldError,
  graphqlRequest,
  parseLatLng,
  toDataError
} from '@pokedex/core';
import { Button } from '../../shared/ui/kit';
import { GRAPHQL_URL, SPRITE_BASE_URL } from '../../config';
import useCollection from '../../shared/hooks/useCollection';
import { rich, useI18n, useT, type I18n, type Wording } from '../../i18n';
import { deviceToken, directionText, distanceText, reasonText, timeLeftText } from './format';
import { geoText, useGeolocation } from './geolocation';
import { DEFAULT_PLACE, GEOCODER_URL, TILE_URL } from './nearbyConfig';
import type { LatLng, MapDrop } from './NearbyMap';
import { createGeocoder, PlaceHit } from './nominatim';
import { LAST_DEVICE_LABEL, LAST_PICKED_LABEL, loadLastPlace, Place, saveLastPlace } from './place';
import PlaceSearch from './PlaceSearch';
import './nearby.css';

/** Leaflet and its CSS load with the map, not with the app. */
const NearbyMap = React.lazy(() => import('./NearbyMap'));

const geocoder = createGeocoder({ baseUrl: GEOCODER_URL });

type Nearby = DropsNearbyQuery['dropsNearby'];
type Drop = Nearby['drops'][number];
type ListState =
  { status: 'idle' | 'loading' } | { status: 'done'; data: Nearby } | { status: 'error'; kind: DataErrorKind };

/** API codes for "the drops service did not answer". */
const DROPS_DOWN = new Set(['DROPS_UNAVAILABLE', 'DROPS_TIMEOUT']);
const UNREACHABLE: DataErrorKind[] = ['network', 'unavailable', 'timeout'];

const dropsErrorText = (kind: DataErrorKind, t: I18n['t']): string =>
  UNREACHABLE.includes(kind) ? t('nearby.dropsDown') : t(`error.${kind}`);

const whereText = (place: Place, t: I18n['t']): string => {
  switch (place.source) {
    case 'default':
    case 'saved':
      if (place.label === LAST_DEVICE_LABEL) return t('nearby.where.lastDevice');
      if (place.label === LAST_PICKED_LABEL) return t('nearby.where.lastPicked');
      return t('nearby.where.named', { place: place.label });
    case 'device':
      return t('nearby.where.device');
    case 'map':
      return t('nearby.where.map');
    case 'typed':
      return t('nearby.where.typed');
    default:
      return t('nearby.where.search', { place: place.label });
  }
};

/** Where a drop is and how long it stays, e.g. "120 m north · 12 min left". */
const dropWords = (drop: Drop, now: number, w: Wording) => ({
  distance: distanceText(drop.distanceM, w),
  direction: directionText(drop.direction, w),
  left: timeLeftText(drop.expiresAt - now, w)
});

const dropLabel = (drop: Drop, now: number, w: Wording) =>
  w.t('nearby.dropLabel', { name: drop.species, ...dropWords(drop, now, w) });

const MapFailed: React.FC = () => <p className="nearby-map__fallback">{useT()('nearby.mapFailed')}</p>;
const MapLoading: React.FC = () => (
  <div className="nearby-map__canvas nearby-map__loading">{useT()('nearby.mapLoading')}</div>
);

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

/** If the map chunk cannot load (offline before it was cached), the list still works. */
class MapBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <MapFailed /> : this.props.children;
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
  const i18n = useI18n();
  const { t } = i18n;
  /** The latest translator for callbacks that outlive a render (a load started before a language change). */
  const words = useRef(i18n);
  words.current = i18n;
  const [place, setPlace] = useState<Place>(() => loadLastPlace() ?? DEFAULT_PLACE);
  const [list, setList] = useState<ListState>({ status: 'idle' });
  const [fitKey, setFitKey] = useState(0);
  const [selectedId, setSelectedId] = useState<string>();
  const [announce, setAnnounce] = useState('');
  const [typed, setTyped] = useState({ lat: '', lng: '' });
  const [typedError, setTypedError] = useState('');
  const [busy, setBusy] = useState<string>();
  const { isCaptured, toggle } = useCollection();
  const mapCentre = useRef<LatLng | undefined>(undefined);
  /** Bumped by every list load and catch: a slow list must not overwrite a newer catch message. */
  const latest = useRef(0);
  const inflight = useRef<AbortController | undefined>(undefined);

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
          const first = errors[0] ?? { message: 'No answer' }; // internal, never shown
          throw DROPS_DOWN.has(first.extensions?.code ?? '')
            ? new DataError('unavailable', first.message)
            : fieldError(first);
        }
        if (ctl.signal.aborted) return;
        setList({ status: 'done', data: data.dropsNearby });
        setFitKey((k) => k + 1);
        const n = data.dropsNearby.drops.length;
        if (mine === latest.current)
          setAnnounce(n ? words.current.plural('nearby.found', n) : words.current.t('nearby.nothing'));
      })
      .catch((error: unknown) => {
        if (ctl.signal.aborted) return;
        const kind = toDataError(error).kind;
        setList({ status: 'error', kind });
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
  const geoStatus = geo.state.status === 'granted' && place.source !== 'device' ? '' : geoText(geo.state, t);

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
      setTypedError(t('nearby.badCoords'));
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
        setAnnounce(words.current.t('nearby.caught', { name: result.species }));
      } else {
        setAnnounce(reasonText(result.reason ?? '', words.current) ?? words.current.t('nearby.catchFailed'));
      }
    } catch (error) {
      setAnnounce(words.current.t(`error.${toDataError(error).kind}`));
    } finally {
      setBusy(undefined);
    }
  };

  const data = list.status === 'done' ? list.data : undefined;
  const mapDrops = useMemo<MapDrop[]>(
    () =>
      data ? data.drops.map((d) => ({ id: d.id, lat: d.lat, lng: d.lng, label: dropLabel(d, data.now, i18n) })) : [],
    [data, i18n]
  );

  return (
    <div className="page nearby-page">
      <div className="page-heading">
        <h1>{t('nearby.title')}</h1>
      </div>
      <p className="nearby-intro">{t('nearby.intro')}</p>

      <section className="nearby-controls" aria-label={t('nearby.choosePlace')}>
        <PlaceSearch geocoder={geocoder} onChoose={onChoosePlace} />
        <div className="nearby-actions">
          <Button variant="primary" onPress={geo.locate}>
            {t('nearby.useLocation')}
          </Button>
          <Button variant="secondary" onPress={() => pickOnMap(mapCentre.current ?? place)}>
            {t('nearby.useCentre')}
          </Button>
        </div>
        <p className="nearby-geo-status" role="status" data-status={geo.state.status}>
          {geoStatus}
        </p>
        <details className="nearby-coords">
          <summary>{t('nearby.coords')}</summary>
          <form className="nearby-typed" onSubmit={submitTyped} aria-label={t('nearby.typeLocation')}>
            <label>
              {t('nearby.latitude')}
              <input
                className="forma-input"
                inputMode="decimal"
                value={typed.lat}
                onChange={(e) => setTyped({ ...typed, lat: e.target.value })}
              />
            </label>
            <label>
              {t('nearby.longitude')}
              <input
                className="forma-input"
                inputMode="decimal"
                value={typed.lng}
                onChange={(e) => setTyped({ ...typed, lng: e.target.value })}
              />
            </label>
            <button type="submit" className="forma-button forma-focusable" data-variant="secondary" data-size="md">
              {t('nearby.showHere')}
            </button>
            <p className="nearby-typed__error" role="status">
              {typedError}
            </p>
          </form>
        </details>
      </section>

      <p className="nearby-meta">
        {whereText(place, t)}{' '}
        <button type="button" className="nearby-refresh" onClick={() => load(place)}>
          {t('nearby.refresh')}
        </button>
      </p>

      <div className="nearby-layout">
        <div className="nearby-map">
          <MapBoundary>
            <Suspense fallback={<MapLoading />}>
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

        <section className="nearby-results" aria-label={t('nearby.drops')}>
          <p className="ask-status" role="status" aria-live="polite">
            {announce}
          </p>
          {list.status === 'error' && (
            <div className="nearby-error" role="alert">
              <p>{dropsErrorText(list.kind, t)}</p>
              <Button variant="secondary" size="sm" onPress={() => load(place)}>
                {t('nearby.retry')}
              </Button>
            </div>
          )}
          {list.status === 'loading' && <p className="nearby-loading">{t('nearby.looking')}</p>}
          {data && data.drops.length === 0 && <p className="nearby-empty">{t('nearby.empty')}</p>}
          {data && data.drops.length > 0 && (
            <ul className="nearby-list" aria-label={t('nearby.list')}>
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
                      <span>{t('nearby.dropLine', dropWords(drop, data.now, i18n))}</span>
                      <button
                        type="button"
                        className="nearby-show"
                        aria-pressed={selected}
                        onClick={() => setSelectedId(selected ? undefined : drop.id)}
                      >
                        {rich(t('nearby.showOnMap'), {
                          name: <span className="visually-hidden">{drop.species} </span>
                        })}
                      </button>
                    </div>
                    {drop.inRange ? (
                      <Button
                        variant="secondary"
                        onPress={() => catchOne(drop)}
                        disabled={busy === drop.id}
                        aria-label={t('nearby.catchName', { name: drop.species })}
                      >
                        {t('nearby.catch')}
                      </Button>
                    ) : (
                      <span className="nearby-drop__hint">{t('nearby.walkCloser')}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <div className="nearby-privacy">
        <h2>{t('nearby.privacyTitle')}</h2>
        <p>{t('nearby.privacy')}</p>
      </div>
    </div>
  );
};

export default NearbyPage;
