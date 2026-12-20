import { coarse, loadLastPlace, metresBetween, parsePlaceSetting, PLACE_STORAGE_KEY, saveLastPlace } from './place';

beforeEach(() => window.localStorage.clear());

test('metresBetween: about 111 m per 0.001° of latitude', () => {
  expect(metresBetween({ lat: 52, lng: 4 }, { lat: 52.001, lng: 4 })).toBeCloseTo(111.2, 0);
  expect(metresBetween({ lat: 1, lng: 1 }, { lat: 1, lng: 1 })).toBe(0);
});

test('coarse keeps 3 decimals', () => {
  expect(coarse(52.379189)).toBe(52.379);
  expect(coarse(-4.90036)).toBe(-4.9);
});

test('parsePlaceSetting reads "lat,lng,Label" and refuses anything else', () => {
  expect(parsePlaceSetting('52.3791,4.9003,Amsterdam Centraal')).toEqual({
    lat: 52.3791,
    lng: 4.9003,
    label: 'Amsterdam Centraal'
  });
  expect(parsePlaceSetting('48.85,2.35,Paris, France')?.label).toBe('Paris, France');
  for (const bad of [undefined, '', '91,0,North', '0,181,East', 'a,b,c', '1,2', '1,2, ']) {
    expect(parsePlaceSetting(bad)).toBeUndefined();
  }
});

test('the last place is stored coarse, and a device fix is stored without its words', () => {
  saveLastPlace({ lat: 52.520008, lng: 13.404954, label: 'your location', source: 'device' });
  const raw = JSON.parse(window.localStorage.getItem(PLACE_STORAGE_KEY) as string);
  expect(raw).toEqual({ lat: 52.52, lng: 13.405, label: 'your last location' });
  expect(window.localStorage.getItem(PLACE_STORAGE_KEY)).not.toContain('52.520008');
  expect(loadLastPlace()).toEqual({ lat: 52.52, lng: 13.405, label: 'your last location', source: 'saved' });
});

test('the default place is not stored; junk in storage is ignored', () => {
  saveLastPlace({ lat: 1, lng: 1, label: 'x', source: 'default' });
  expect(window.localStorage.getItem(PLACE_STORAGE_KEY)).toBeNull();
  window.localStorage.setItem(PLACE_STORAGE_KEY, '{"lat":200,"lng":1,"label":"x"}');
  expect(loadLastPlace()).toBeUndefined();
  window.localStorage.setItem(PLACE_STORAGE_KEY, 'not json');
  expect(loadLastPlace()).toBeUndefined();
});
