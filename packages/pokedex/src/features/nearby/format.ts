/** Drops nearby, in words: shared with the native app through @pokedex/core. */
import { isDeviceToken, newDeviceToken } from '@pokedex/core';

export { distanceText, REASON_TEXT, timeLeftText } from '@pokedex/core';

/** A random token kept on this device; the server stores only its hash. */
export const deviceToken = (storage: Storage = window.localStorage): string => {
  const key = 'pokedex-device';
  const existing = storage.getItem(key);
  if (isDeviceToken(existing)) return existing;
  const token = newDeviceToken();
  try {
    storage.setItem(key, token);
  } catch {
    // Storage refused: the token lasts this visit only.
  }
  return token;
};
