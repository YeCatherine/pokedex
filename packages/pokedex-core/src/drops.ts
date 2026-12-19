/**
 * Drops nearby, in words: the list works without a map or a screen, on the
 * web and in the native app.
 */

export const distanceText = (metres: number): string =>
  metres < 1000 ? `${Math.round(metres)} m` : `${(metres / 1000).toFixed(1)} km`;

export const timeLeftText = (seconds: number): string => {
  if (seconds <= 0) return 'gone';
  const minutes = Math.floor(seconds / 60);
  return minutes < 1 ? 'less than a minute left' : `${minutes} min left`;
};

/** Why a catch was refused, in plain words. */
export const REASON_TEXT: Record<string, string> = {
  'out-of-range': 'You are too far away. Get within 40 m and try again.',
  expired: 'It has gone. New creatures drop every 15 minutes.',
  'already-caught': 'You already caught this one.',
  'too-fast': 'That was too far, too quickly, since your last catch. Try again in a moment.',
  'unknown-drop': 'That drop does not exist any more. Refresh the list.'
};

/** The shape the drops service accepts for a device token. */
export const isDeviceToken = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9-]{16,128}$/.test(value);

/** A new random device token (the server stores only its hash). */
export const newDeviceToken = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');

/** A typed "lat, lng" pair, or null when it is not a place on Earth. */
export function parseLatLng(lat: string, lng: string): { lat: number; lng: number } | null {
  const a = Number(lat.trim()),
    b = Number(lng.trim());
  if (!lat.trim() || !lng.trim() || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (a < -90 || a > 90 || b < -180 || b > 180) return null;
  return { lat: a, lng: b };
}
