import { createTranslator, DICTIONARIES } from '../../i18n/translate';
import { REASONS, deviceToken, directionText, distanceText, reasonText, timeLeftText } from './format';

describe('Nearby words', () => {
  test('distance and time left read naturally', () => {
    expect(distanceText(83)).toBe('83 m');
    expect(distanceText(1530)).toBe('1.5 km');
    expect(timeLeftText(14 * 60 + 5)).toBe('14 min left');
    expect(timeLeftText(30)).toBe('less than a minute left');
    expect(timeLeftText(0)).toBe('gone');
  });

  test('every refusal reason from the service has a sentence', () => {
    for (const reason of ['out-of-range', 'expired', 'already-caught', 'too-fast', 'unknown-drop']) {
      expect(reasonText(reason)).toMatch(/\.$/);
    }
    expect(REASONS).toHaveLength(5);
    expect(reasonText('something-new')).toBeUndefined();
  });

  test('read in the chosen language', () => {
    const de = createTranslator('de', DICTIONARIES.de);
    expect(distanceText(1530, de)).toBe('1,5 km');
    expect(timeLeftText(14 * 60 + 5, de)).toBe(DICTIONARIES.de['nearby.minutesLeft'].replace('{count}', '14'));
    expect(directionText('north-east', de)).toBe(DICTIONARIES.de['dir.north-east']);
    expect(directionText('up', de)).toBe('up');
  });

  test('the device token is created once and reused', () => {
    window.localStorage.removeItem('pokedex-device');
    const first = deviceToken();
    expect(first).toMatch(/^[A-Za-z0-9-]{16,128}$/);
    expect(deviceToken()).toBe(first);
  });
});
