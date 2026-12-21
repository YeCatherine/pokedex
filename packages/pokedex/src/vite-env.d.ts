/// <reference types="vite/client" />

/** Build-time settings, read from the environment or .env files (see vite.config.ts). */
interface ImportMetaEnv {
  readonly REACT_APP_POKEAPI_BASE_URL?: string;
  readonly REACT_APP_SPRITE_BASE_URL?: string;
  readonly REACT_APP_LOGO_URL?: string;
  readonly REACT_APP_RANDOM_SEED?: string;
  readonly REACT_APP_VISUAL_INDEX_URL?: string;
  readonly REACT_APP_GRAPHQL_URL?: string;
  readonly REACT_APP_COMPARE_REMOTE_URL?: string;
  readonly REACT_APP_COMPARE_REMOTE_TIMEOUT_MS?: string;
  readonly REACT_APP_BUILD_ID?: string;
  readonly REACT_APP_DESKTOP?: string;
  readonly REACT_APP_DROPS?: string;
  readonly REACT_APP_OPS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
