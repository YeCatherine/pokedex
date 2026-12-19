import React, { useCallback, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import useCatalog from '../../Hooks/useCatalog';
import { CompareCreature, namesFromParam } from '../../contracts/compare';
import { loadPokemonDetail } from '../../Services/pokedexData';
import { ErrorState, Skeleton } from '../UI/kit';
import useCompareModule from '../../Hooks/useCompareModule';
import type { CompareLoadErrorKind } from '../../Services/compareModule';
import { getIdFromURL } from '../../Services/Common';
import { SPRITE_BASE_URL } from '../../config';

const FAILURE: Record<CompareLoadErrorKind, { title: string; description: string }> = {
  unavailable: {
    title: 'Compare is not available right now',
    description: 'It could not be loaded. Everything else in the Pokédex still works.'
  },
  timeout: {
    title: 'Compare is taking too long',
    description: 'It did not load in time. Everything else in the Pokédex still works.'
  },
  incompatible: {
    title: 'Compare needs an update',
    description:
      'The Compare feature that was loaded does not match this version of the Pokédex. Everything else still works.'
  }
};

/** The host's data, in the shape of the Compare contract. */
export const loadCompareCreature = async (name: string, signal: AbortSignal): Promise<CompareCreature | null> => {
  const detail = await loadPokemonDetail(name, signal);
  if (!detail) return null;
  const { pokemon } = detail;
  return {
    name: pokemon.name,
    id: typeof pokemon.id === 'number' ? pokemon.id : undefined,
    types: pokemon.types.map((t) => t.type.name),
    stats: pokemon.stats.map((s) => ({ name: s.stat.name, value: Number(s.base_stat) })),
    height: Number(pokemon.height),
    weight: Number(pokemon.weight)
  };
};

/** Keeps a Compare module that throws while rendering inside this page. */
export class CompareBoundary extends React.Component<
  { onError: (error: unknown) => void; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    this.props.onError(error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const renderCreatureLink = (name: string, children: React.ReactNode) => <Link to={`/pokemon/${name}`}>{children}</Link>;

/**
 * Hosts the Compare feature: owns the selection (in the URL, so it is a deep
 * link and survives reloads), the catalog for the picker and the data loader.
 * The feature itself is loaded on first visit, from the app's own chunk or
 * from the remote (see Services/compareModule); if that fails, only this
 * page says so.
 */
const ComparePage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const raw = params.get('names');
  const names = useMemo(() => namesFromParam(raw), [raw]);
  const { pokemons } = useCatalog();
  const options = useMemo(() => pokemons.map((entry) => entry.name), [pokemons]);
  /** The small sprite (96 px) for the picker and slots, from the catalog's id. */
  const imageFor = useMemo(() => {
    const ids = new Map(
      pokemons.map((entry) => [entry.name, typeof entry.id !== 'undefined' ? entry.id : getIdFromURL(entry.url)])
    );
    return (name: string) => {
      const id = ids.get(name);
      return typeof id === 'undefined' ? undefined : `${SPRITE_BASE_URL}/${id}.png`;
    };
  }, [pokemons]);

  // Write back the cleaned-up selection (dropped duplicates, bad names, extras).
  const canonical = names.join(',');
  React.useEffect(() => {
    if (raw !== null && raw !== canonical) {
      setParams(canonical ? { names: canonical } : {}, { replace: true });
    }
  }, [raw, canonical, setParams]);

  const onChange = useCallback(
    (next: string[]) => setParams(next.length ? { names: next.join(',') } : {}, { replace: true }),
    [setParams]
  );

  const { state, retry, fail } = useCompareModule();

  return (
    <div className="page compare-page">
      <div className="page-heading">
        <h1>Compare</h1>
      </div>
      {state.status === 'loading' && (
        <div aria-busy="true" aria-label="Loading Compare">
          <Skeleton height="16rem" radius="var(--forma-radius-card)" />
        </div>
      )}
      {state.status === 'error' && (
        <div className="load-error" data-error-kind={state.error.kind}>
          <ErrorState
            title={FAILURE[state.error.kind].title}
            description={FAILURE[state.error.kind].description}
            onRetry={retry}
          />
        </div>
      )}
      {state.status === 'ready' && (
        <CompareBoundary onError={fail}>
          <state.module.default
            names={names}
            options={options}
            load={loadCompareCreature}
            onChange={onChange}
            renderCreatureLink={renderCreatureLink}
            imageFor={imageFor}
          />
        </CompareBoundary>
      )}
    </div>
  );
};

export default ComparePage;
