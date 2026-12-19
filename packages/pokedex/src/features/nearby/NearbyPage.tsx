import React, { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CATCH_DROP,
  DROPS_NEARBY,
  DropsNearbyQuery,
  describeDataError,
  fieldError,
  graphqlRequest,
  toDataError
} from '@pokedex/core';
import { Button, PageState } from '../../Components/UI/kit';
import { GRAPHQL_URL, SPRITE_BASE_URL } from '../../config';
import useCollection from '../../Hooks/useCollection';
import { REASON_TEXT, deviceToken, distanceText, timeLeftText } from './format';
import './nearby.css';

type Nearby = DropsNearbyQuery['dropsNearby'];
interface Where {
  lat: number;
  lng: number;
  how: 'device' | 'typed';
}

/**
 * Drops nearby, list first: what dropped around you, how far and which way,
 * and a Catch button when you are close enough. Location comes from the
 * browser only after you press the button (explained first), or you type it.
 * It is sent with each request and not stored.
 */
const NearbyPage: React.FC = () => {
  const [where, setWhere] = useState<Where>();
  const [list, setList] = useState<
    { status: 'idle' | 'loading' } | { status: 'done'; data: Nearby } | { status: 'error'; message: string }
  >({
    status: 'idle'
  });
  const [announce, setAnnounce] = useState('');
  const [typed, setTyped] = useState({ lat: '', lng: '' });
  const [busy, setBusy] = useState<string>();
  const { isCaptured, toggle } = useCollection();
  const heading = useRef<HTMLHeadingElement>(null);
  /** Bumped by every list load and catch: a slow list must not overwrite a newer catch message. */
  const latest = useRef(0);

  const load = useCallback((at: Where) => {
    const mine = ++latest.current;
    setWhere(at);
    setList({ status: 'loading' });
    graphqlRequest(GRAPHQL_URL, DROPS_NEARBY, { lat: at.lat, lng: at.lng })
      .then(({ data, errors }) => {
        if (!data?.dropsNearby) throw fieldError(errors[0]);
        setList({ status: 'done', data: data.dropsNearby });
        const n = data.dropsNearby.drops.length;
        if (mine === latest.current) setAnnounce(n ? `${n} creatures nearby` : 'Nothing nearby right now');
      })
      .catch((error: unknown) => setList({ status: 'error', message: describeDataError(toDataError(error).kind) }));
  }, []);

  const locateDevice = () => {
    if (!('geolocation' in navigator)) {
      setAnnounce('This browser cannot share a location. Type one instead.');
      return;
    }
    setAnnounce('Asking the browser for your location…');
    navigator.geolocation.getCurrentPosition(
      (p) => load({ lat: p.coords.latitude, lng: p.coords.longitude, how: 'device' }),
      () => setAnnounce('Location was not shared. You can type one instead.'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  };

  const submitTyped = (event: React.FormEvent) => {
    event.preventDefault();
    const lat = Number(typed.lat);
    const lng = Number(typed.lng);
    if (!typed.lat || !typed.lng || !(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180)) {
      setAnnounce('Latitude must be between -90 and 90, longitude between -180 and 180.');
      return;
    }
    load({ lat, lng, how: 'typed' });
  };

  const catchOne = async (drop: Nearby['drops'][number]) => {
    if (!where) return;
    latest.current += 1;
    setBusy(drop.id);
    try {
      const { data, errors } = await graphqlRequest(GRAPHQL_URL, CATCH_DROP, {
        dropId: drop.id,
        lat: where.lat,
        lng: where.lng,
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

  return (
    <div className="page nearby-page">
      <div className="page-heading">
        <h1 ref={heading}>Drops nearby</h1>
      </div>
      <p className="nearby-intro">
        Creatures drop around you for 15 minutes at a time. Get within 40 m of one to catch it. Your location is sent
        with each request to find drops and check catches; it is not stored.
      </p>
      <div className="nearby-where">
        <Button variant="primary" onPress={locateDevice}>
          Use my location
        </Button>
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
          <button type="submit" className="forma-button">
            Show drops here
          </button>
        </form>
      </div>
      <p className="ask-status" role="status" aria-live="polite">
        {announce}
      </p>
      {list.status === 'error' && (
        <PageState tone="danger" title="Drops are not available right now" description={list.message} />
      )}
      {list.status === 'loading' && <p>Looking around…</p>}
      {list.status === 'done' && (
        <>
          <p className="nearby-meta">
            Around {where?.how === 'device' ? 'your location' : 'the typed location'} ·{' '}
            <button type="button" className="nearby-refresh" onClick={() => where && load(where)}>
              Refresh
            </button>
          </p>
          <ul className="nearby-list" aria-label="Creatures nearby">
            {list.data.drops.map((drop) => {
              const left = drop.expiresAt - list.data.now;
              return (
                <li key={drop.id} className="nearby-drop">
                  <img src={`${SPRITE_BASE_URL}/${drop.speciesId}.png`} alt="" width={56} height={56} loading="lazy" />
                  <div className="nearby-drop__body">
                    <Link className="nearby-drop__name" to={`/pokemon/${drop.species}`}>
                      {drop.species}
                    </Link>
                    <span>
                      {distanceText(drop.distanceM)} {drop.direction} · {timeLeftText(left)}
                    </span>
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
        </>
      )}
    </div>
  );
};

export default NearbyPage;
