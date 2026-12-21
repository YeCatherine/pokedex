/// <reference types="vite/client" />

/** Build-time settings, read from the environment or .env files (see vite.config.ts). */
interface ImportMetaEnv {
  readonly VITE_POKEAPI_BASE_URL?: string;
  readonly VITE_SPRITE_BASE_URL?: string;
  readonly VITE_LOGO_URL?: string;
  readonly VITE_RANDOM_SEED?: string;
  readonly VITE_VISUAL_INDEX_URL?: string;
  readonly VITE_GRAPHQL_URL?: string;
  readonly VITE_COMPARE_REMOTE_URL?: string;
  readonly VITE_COMPARE_REMOTE_TIMEOUT_MS?: string;
  readonly VITE_BUILD_ID?: string;
  readonly VITE_DESKTOP?: string;
  readonly VITE_DROPS?: string;
  readonly VITE_OPS?: string;
  readonly VITE_STATIC_API?: string;
  readonly VITE_DEMO_TOUR?: string;
  readonly VITE_DEMO_DATA?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
