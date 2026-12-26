import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import NearbyPage from './NearbyPage';
import { PLACE_STORAGE_KEY } from './place';

const NOW = 1800000000;
const DROPS = [
  {
    id: 'd1',
    speciesId: 8,
    species: 'tidewhisk',
    lat: 52.3802,
    lng: 4.9003,
    expiresAt: NOW + 720,
    distanceM: 120,
    direction: 'north',
    inRange: false
  },
  {
    id: 'd2',
    speciesId: 3,
    species: 'cloudseal',
    lat: 52.3791,
    lng: 4.9004,
    expiresAt: NOW + 300,
    distanceM: 8,
    direction: 'east',
    inRange: true
  }
];

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;
let dropsReply: () => Response;
const requests: { url: string; body?: { query: string; variables: Record<string, number> } }[] = [];

const dropsOk = (drops = DROPS) =>
  new Response(JSON.stringify({ data: { dropsNearby: { now: NOW, drops, traceId: 't' } } }));

const fetchStub: Handler = (url, init) => {
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  requests.push({ url, body });
  if (url.includes('/search?')) {
    return new Response(
      JSON.stringify([
        { place_id: 1, lat: '52.3731', lon: '4.8926', display_name: 'Dam, Amsterdam' },
        { place_id: 2, lat: '52.3676', lon: '4.9041', display_name: 'Amsterdam, Netherlands' }
      ])
    );
  }
  return dropsReply();
};

const dropsRequests = () => requests.filter((r) => r.body?.query.includes('DropsNearby'));

const geolocation = {
  getCurrentPosition: vi.fn(),
  watchPosition: vi.fn(() => 1),
  clearWatch: vi.fn()
};

beforeEach(() => {
  requests.length = 0;
  dropsReply = () => dropsOk();
  window.localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(fetchStub));
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: geolocation });
  geolocation.getCurrentPosition.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <NearbyPage />
    </MemoryRouter>
  );

const list = () => screen.findByRole('list', { name: 'Creatures nearby' });

test('starts at the default place and loads drops there, without asking for a location', async () => {
  renderPage();
  expect(
    screen.getByText('Showing drops around Amsterdam Centraal — use your location or search a place.', { exact: false })
  ).toBeInTheDocument();
  expect(within(await list()).getAllByRole('listitem')).toHaveLength(2);
  expect(dropsRequests()[0].body?.variables).toEqual({ lat: 52.3791, lng: 4.9003 });
  expect(geolocation.getCurrentPosition).not.toHaveBeenCalled();
  expect(geolocation.watchPosition).not.toHaveBeenCalled();
  // No coordinates went anywhere but the drops request.
  expect(requests.every((r) => r.body?.query.includes('DropsNearby'))).toBe(true);
});

test('the last chosen place comes back on the next visit', async () => {
  window.localStorage.setItem(PLACE_STORAGE_KEY, JSON.stringify({ lat: 52.52, lng: 13.405, label: 'Berlin' }));
  renderPage();
  expect(screen.getByText(/Showing drops around Berlin/)).toBeInTheDocument();
  await list();
  expect(dropsRequests()[0].body?.variables).toEqual({ lat: 52.52, lng: 13.405 });
});

test('place search is a keyboard combobox: Enter to search, arrows, Enter to choose, Escape to close', async () => {
  const user = userEvent.setup();
  renderPage();
  await list();
  const box = screen.getByRole('combobox', { name: 'Search for a place' });
  expect(box).toHaveAttribute('aria-expanded', 'false');
  await user.type(box, 'Dam');
  // Nominatim forbids search-as-you-type: nothing is sent until Enter.
  await new Promise((done) => setTimeout(done, 1200));
  expect(requests.some((r) => r.url.includes('/search?'))).toBe(false);
  await user.keyboard('{Enter}');
  const listbox = await screen.findByRole('listbox', { name: 'Places' }, { timeout: 3000 });
  expect(box).toHaveAttribute('aria-expanded', 'true');
  expect(box).toHaveAttribute('aria-controls', listbox.id);
  const options = within(listbox).getAllByRole('option');
  expect(options).toHaveLength(2);
  expect(requests.find((r) => r.url.includes('/search?'))?.url).toContain('q=Dam');

  await user.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}');
  expect(box).toHaveAttribute('aria-activedescendant', options[0].id);
  expect(options[0]).toHaveAttribute('aria-selected', 'true');

  await user.keyboard('{Escape}');
  expect(box).toHaveAttribute('aria-expanded', 'false');
  expect(box).not.toHaveAttribute('aria-activedescendant');

  await user.keyboard('{ArrowDown}{Enter}');
  expect(box).toHaveValue('Dam, Amsterdam');
  expect(box).toHaveAttribute('aria-expanded', 'false');
  await waitFor(() => expect(dropsRequests().at(-1)?.body?.variables).toEqual({ lat: 52.3731, lng: 4.8926 }));
  expect(screen.getByText('Showing drops around Dam, Amsterdam.', { exact: false })).toBeInTheDocument();
  expect(JSON.parse(window.localStorage.getItem(PLACE_STORAGE_KEY) as string)).toEqual({
    lat: 52.373,
    lng: 4.893,
    label: 'Dam, Amsterdam'
  });
  expect(requests.filter((r) => r.url.includes('/search?'))).toHaveLength(1);
});

test('place search has a Search button; short text is explained and not sent', async () => {
  const user = userEvent.setup();
  renderPage();
  await list();
  const box = screen.getByRole('combobox', { name: 'Search for a place' });
  await user.type(box, 'Ce');
  await user.click(screen.getByRole('button', { name: 'Search' }));
  expect(screen.getByText('Type at least 3 letters.')).toBeInTheDocument();
  expect(requests.some((r) => r.url.includes('/search?'))).toBe(false);
  // Not "Dam": the page's geocoder keeps earlier answers, and this must reach the network.
  await user.type(box, 'ntraal');
  await user.click(screen.getByRole('button', { name: 'Search' }));
  expect(await screen.findByRole('listbox', { name: 'Places' })).toBeInTheDocument();
  expect(requests.filter((r) => r.url.includes('/search?'))).toHaveLength(1);
});

test('list and map stay in sync: selecting either highlights both', async () => {
  const user = userEvent.setup();
  renderPage();
  const items = within(await list()).getAllByRole('listitem');
  const tidewhiskMarker = await screen.findByRole('button', { name: 'tidewhisk, 120 m north, 12 min left' });
  const cloudsealMarker = screen.getByRole('button', { name: 'cloudseal, 8 m east, 5 min left' });

  await user.click(screen.getByRole('button', { name: 'Show tidewhisk on map' }));
  expect(screen.getByRole('button', { name: 'Show tidewhisk on map' })).toHaveAttribute('aria-pressed', 'true');
  await waitFor(() => expect(tidewhiskMarker).toHaveAttribute('aria-pressed', 'true'));
  expect(tidewhiskMarker).toHaveClass('is-selected');
  expect(items[0]).toHaveClass('is-selected');

  // The marker is a keyboard button: Enter selects it and its list item.
  cloudsealMarker.focus();
  await user.keyboard('{Enter}');
  await waitFor(() => expect(items[1]).toHaveClass('is-selected'));
  expect(screen.getByRole('button', { name: 'Show cloudseal on map' })).toHaveAttribute('aria-pressed', 'true');
  expect(items[0]).not.toHaveClass('is-selected');
  expect(cloudsealMarker).toHaveAttribute('aria-pressed', 'true');
  expect(tidewhiskMarker).toHaveAttribute('aria-pressed', 'false');
});

test('the map shows the OpenStreetMap attribution', async () => {
  renderPage();
  await list();
  const link = await screen.findByRole('link', { name: 'OpenStreetMap' });
  expect(link).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
  // The 40 m catch circle is drawn with the theme's styles and does not swallow map clicks.
  const circle = document.querySelector('.leaflet-overlay-pane path');
  expect(circle).toHaveClass('nearby-range');
  expect(circle).not.toHaveClass('leaflet-interactive');
});

test('an unreachable drops service is a compact error with Retry; place controls keep working', async () => {
  const user = userEvent.setup();
  dropsReply = () => {
    throw new TypeError('Failed to fetch');
  };
  renderPage();
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('The drops service can’t be reached right now');
  expect(screen.getByRole('combobox', { name: 'Search for a place' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Use my location' })).toBeEnabled();
  expect(screen.queryByRole('heading', { name: /not available/ })).not.toBeInTheDocument();

  dropsReply = () => dropsOk();
  await user.click(within(alert).getByRole('button', { name: 'Retry' }));
  expect(within(await list()).getAllByRole('listitem')).toHaveLength(2);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('the API reporting the drops service down reads as unreachable too', async () => {
  dropsReply = () =>
    new Response(
      JSON.stringify({ data: null, errors: [{ message: 'down', extensions: { code: 'DROPS_UNAVAILABLE' } }] })
    );
  renderPage();
  expect(await screen.findByRole('alert')).toHaveTextContent('can’t be reached');
});

test('no drops here is not an error', async () => {
  dropsReply = () => dropsOk([]);
  renderPage();
  expect(await screen.findByText('No creatures around here right now.', { exact: false })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('Use my location: recentres on the fix and reloads drops there', async () => {
  const user = userEvent.setup();
  renderPage();
  await list();
  await user.click(screen.getByRole('button', { name: 'Use my location' }));
  expect(screen.getByText('Asking the browser for your location…')).toBeInTheDocument();
  const [ok] = geolocation.getCurrentPosition.mock.calls[0] as [PositionCallback];
  act(() => ok({ coords: { latitude: 52.52, longitude: 13.405, accuracy: 10 }, timestamp: 0 } as GeolocationPosition));
  await waitFor(() => expect(dropsRequests().at(-1)?.body?.variables).toEqual({ lat: 52.52, lng: 13.405 }));
  expect(screen.getByText('Showing drops around your location.', { exact: false })).toBeInTheDocument();
  await list();
  expect(screen.queryByText('Asking the browser for your location…')).not.toBeInTheDocument();
});

test('a denied location explains how to allow it and keeps the default place working', async () => {
  const user = userEvent.setup();
  renderPage();
  await list();
  await user.click(screen.getByRole('button', { name: 'Use my location' }));
  const [, fail] = geolocation.getCurrentPosition.mock.calls[0] as [PositionCallback, PositionErrorCallback];
  act(() => fail({ code: 1, message: 'denied' } as GeolocationPositionError));
  expect(screen.getByText(/Location is blocked for this site/)).toBeInTheDocument();
  expect(screen.queryByText('Asking the browser for your location…')).not.toBeInTheDocument();
  expect(screen.getByText(/Showing drops around Amsterdam Centraal/)).toBeInTheDocument();
  expect(within(await list()).getAllByRole('listitem')).toHaveLength(2);
});

test('coordinates can still be typed, and bad ones are refused', async () => {
  const user = userEvent.setup();
  renderPage();
  await list();
  await user.click(screen.getByText('Enter coordinates'));
  await user.type(screen.getByLabelText('Latitude'), '123');
  await user.type(screen.getByLabelText('Longitude'), '4');
  await user.click(screen.getByRole('button', { name: 'Show drops here' }));
  expect(screen.getByText(/Latitude must be between -90 and 90/)).toBeInTheDocument();
  await user.clear(screen.getByLabelText('Latitude'));
  await user.type(screen.getByLabelText('Latitude'), '48.85');
  await user.click(screen.getByRole('button', { name: 'Show drops here' }));
  await waitFor(() => expect(dropsRequests().at(-1)?.body?.variables).toEqual({ lat: 48.85, lng: 4 }));
  expect(screen.getByText(/Showing drops around the typed location/)).toBeInTheDocument();
});

test('the privacy note says where location, tiles and search text go', async () => {
  renderPage();
  await list();
  const note = screen.getByRole('heading', { name: 'Your location and privacy' }).parentElement as HTMLElement;
  expect(note).toHaveTextContent('sent only with drops requests');
  expect(note).toHaveTextContent('not stored on the server');
  expect(note).toHaveTextContent('Map tiles come from OpenStreetMap');
  expect(note).toHaveTextContent('OpenStreetMap Nominatim');
});
