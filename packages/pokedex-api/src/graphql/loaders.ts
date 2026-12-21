import DataLoader from 'dataloader';
import { PokeApiClient, UpstreamError } from '../upstream/pokeapi.client';
import { Resource } from '../upstream/validators';
import type { Json } from '../json';


/** A PokeAPI name or numeric id; anything else must not reach an upstream path. */
export const KEY = /^[a-z0-9-]{1,64}$/;

export interface LoaderOptions {
  /** Most keys per batch, and most upstream reads in flight per loader. */
  maxBatchSize: number;
  /** Called with the size of every batch (tests and diagnostics). */
  onBatch?: (size: number) => void;
}

export interface Loaders {
  pokemon: DataLoader<string, Json | null>;
  species: DataLoader<string, Json | null>;
}

/** Runs at most `limit` tasks at a time, in submission order. */
const limiter = (limit: number) => {
  let active = 0;
  const queue: Array<() => void> = [];
  const next = () => {
    if (active >= limit || !queue.length) return;
    active += 1;
    queue.shift()!();
  };
  return <T>(task: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      queue.push(() =>
        task()
          .then(resolve, reject)
          .finally(() => {
            active -= 1;
            next();
          })
      );
      next();
    });
};

/**
 * One loader per resource. PokeAPI has no batch endpoint, so a batch is a
 * set of single reads: DataLoader caps the keys per batch, and a shared
 * limiter caps the reads in flight across all batches of the request
 * (DataLoader dispatches the batches of one tick concurrently). A missing
 * resource resolves to null; any other failure rejects only its own key.
 */
const loader = (client: PokeApiClient, resource: Resource, path: (key: string) => string, options: LoaderOptions) => {
  const run = limiter(options.maxBatchSize);
  return new DataLoader<string, Json | null>(
    async (keys) => {
      options.onBatch?.(keys.length);
      return Promise.all(
        keys.map((key) =>
          // Keys can come from upstream bodies (a species' name), so check them here too.
          !KEY.test(key)
            ? new UpstreamError('malformed', `Upstream returned an invalid ${resource} name`)
            : run(() => client.fetch(resource, path(key)) as Promise<Json>).catch((error: unknown) => {
                if (error instanceof UpstreamError && error.kind === 'not_found') return null;
                return error instanceof Error ? error : new Error(String(error));
              })
        )
      );
    },
    { maxBatchSize: options.maxBatchSize }
  );
};

/** Fresh loaders for one GraphQL request, so their memoisation never outlives it. */
export const createLoaders = (client: PokeApiClient, options: LoaderOptions): Loaders => ({
  pokemon: loader(client, 'pokemon', (name) => `pokemon/${name}`, options),
  species: loader(client, 'pokemon-species', (name) => `pokemon-species/${name}`, options)
});
