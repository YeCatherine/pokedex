import { LANGUAGES } from '../../i18n';
import { CAMERA_MESSAGES } from './messages';

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

test.each(LANGUAGES)('%s has every camera message, with the same placeholders as English', (language) => {
  const dictionary = CAMERA_MESSAGES[language];
  expect(Object.keys(dictionary).sort()).toEqual(Object.keys(CAMERA_MESSAGES.en).sort());
  for (const [key, english] of Object.entries(CAMERA_MESSAGES.en)) {
    const text = dictionary[key as keyof typeof dictionary];
    expect(text.trim(), key).not.toBe('');
    expect(placeholders(text), key).toEqual(placeholders(english));
  }
});
