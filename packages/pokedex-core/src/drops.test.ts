import { describe, expect, it } from 'vitest';
import { distanceText, isDeviceToken, newDeviceToken, parseLatLng, REASON_TEXT, timeLeftText } from './drops';

describe('drops in words', () => {
  it('says distances and time left plainly', () => {
    expect(distanceText(12.4)).toBe('12 m');
    expect(distanceText(1530)).toBe('1.5 km');
    expect(timeLeftText(0)).toBe('gone');
    expect(timeLeftText(30)).toBe('less than a minute left');
    expect(timeLeftText(185)).toBe('3 min left');
  });

  it('has a sentence for every refusal the service sends', () => {
    for (const reason of ['out-of-range', 'expired', 'already-caught', 'too-fast', 'unknown-drop'])
      expect(REASON_TEXT[reason]).toMatch(/\.$/);
  });

  it('makes device tokens the service accepts', () => {
    expect(isDeviceToken(newDeviceToken())).toBe(true);
    expect(isDeviceToken('short')).toBe(false);
    expect(isDeviceToken('x'.repeat(16) + ';')).toBe(false);
  });

  it('accepts only real coordinates', () => {
    expect(parseLatLng('52.52', ' 13.405')).toEqual({ lat: 52.52, lng: 13.405 });
    expect(parseLatLng('', '13')).toBeNull();
    expect(parseLatLng('91', '0')).toBeNull();
    expect(parseLatLng('0', '-181')).toBeNull();
    expect(parseLatLng('abc', '1')).toBeNull();
  });
});
