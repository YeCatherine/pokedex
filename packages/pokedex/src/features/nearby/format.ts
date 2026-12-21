/** Drops nearby, in words, in the chosen language (English by default, as @pokedex/core says them). */
import { isDeviceToken, newDeviceToken } from '@pokedex/core';
import { EN, type MessageKey, type Wording } from '../../i18n';

/** "83 m", "1.5 km". */
export const distanceText = (metres: number, w: Wording = EN): string =>
  metres < 1000 ? w.formatUnit(Math.round(metres), 'meter') : w.formatUnit(metres / 1000, 'kilometer');

/** "14 min left", "less than a minute left", "gone". */
export const timeLeftText = (seconds: number, w: Wording = EN): string => {
  if (seconds <= 0) return w.t('nearby.gone');
  const minutes = Math.floor(seconds / 60);
  return minutes < 1 ? w.t('nearby.lessThanMinute') : w.t('nearby.minutesLeft', { count: minutes });
};

/** The service's compass word ("north-east") in the chosen language; unknown words as they came. */
export const directionText = (direction: string, w: Wording = EN): string => {
  const key = `dir.${direction}` as MessageKey;
  const text = w.t(key);
  return text === undefined || text === key ? direction : text;
};

/** The catch refusals the service reports (see services/drops-rs). */
export const REASONS = ['out-of-range', 'expired', 'already-caught', 'too-fast', 'unknown-drop'] as const;

/** Why a catch was refused, in plain words; undefined for a reason the app does not know. */
export const reasonText = (reason: string, w: Wording = EN): string | undefined =>
  (REASONS as readonly string[]).includes(reason) ? w.t(`nearby.reason.${reason}` as MessageKey) : undefined;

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
