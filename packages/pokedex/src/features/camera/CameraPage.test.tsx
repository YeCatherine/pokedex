import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import CameraPage from './CameraPage';
import WhoIsThis from './who/WhoIsThis';
import type useClipModel from './clip/useClipModel';
import { I18nProvider } from '../../i18n';

vi.mock('./image', () => ({
  toPixels: vi.fn(async () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }))
}));
vi.mock('../describe/useVisualIndex', () => ({
  loadVisualIndex: async () => ({
    version: 1,
    source: 'test',
    entries: [
      { id: 25, name: 'pikachu' },
      { id: 26, name: 'raichu' },
      { id: 172, name: 'pichu' }
    ]
  })
}));

const Where = () => <output data-testid="where">{useLocation().search}</output>;

const page = (url = '/camera') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route
          path="/camera"
          element={
            <>
              <CameraPage />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>
  );

type Model = ReturnType<typeof useClipModel>;
const model = (over: Partial<Model> = {}): Model => ({
  state: { status: 'off' },
  install: vi.fn(),
  remove: vi.fn(async () => undefined),
  search: vi.fn(),
  ...over
});

const photo = () => new File([new Uint8Array([1, 2, 3])], 'plush.jpg', { type: 'image/jpeg' });

beforeEach(() => {
  window.localStorage.clear();
  URL.createObjectURL = vi.fn(() => 'blob:photo');
  URL.revokeObjectURL = vi.fn();
});

describe('CameraPage', () => {
  test('opens on "Who is this?" with the model offer and nothing downloaded', () => {
    page();
    expect(screen.getByRole('heading', { level: 1, name: 'Camera' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Who is this?' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: /Download model \(118 MB\)/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Take or choose a photo')).toBeDisabled();
  });

  test('the tab follows ?mode and the URL follows the tab, by keyboard too', async () => {
    page('/camera?mode=card');
    expect(screen.getByRole('tab', { name: 'Read my card' })).toHaveAttribute('aria-selected', 'true');
    screen.getByRole('tab', { name: 'Read my card' }).focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Who is this?' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('where')).toHaveTextContent('?mode=who');
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByTestId('where')).toHaveTextContent('?mode=card');
  });

  test('an unknown mode falls back to "Who is this?"', () => {
    page('/camera?mode=zoom');
    expect(screen.getByRole('tab', { name: 'Who is this?' })).toHaveAttribute('aria-selected', 'true');
  });

  test('speaks the language the app is set to', () => {
    window.localStorage.setItem('pokedex.language', 'de');
    render(
      <I18nProvider>
        <MemoryRouter initialEntries={['/camera']}>
          <CameraPage />
        </MemoryRouter>
      </I18nProvider>
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Kamera' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Wer ist das?' })).toBeInTheDocument();
  });
});

describe('WhoIsThis', () => {
  const show = (m: Model) =>
    render(
      <MemoryRouter>
        <WhoIsThis model={m} />
      </MemoryRouter>
    );

  test('install asks the model to download', async () => {
    const m = model();
    show(m);
    await userEvent.click(screen.getByRole('button', { name: /Download model/ }));
    expect(m.install).toHaveBeenCalled();
  });

  test('shows download progress in MB, counted the way the offer counts them', () => {
    show(model({ state: { status: 'downloading', loaded: 42_000_000, total: 89_000_000 } }));
    expect(screen.getByText(/42 of 89 MB/)).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Model download' })).toBeInTheDocument();
  });

  test('a photo returns the closest species as creature cards, best first', async () => {
    const search = vi.fn(async () => ({
      hits: [
        { speciesId: 25, score: 0.91 },
        { speciesId: 172, score: 0.84 },
        { speciesId: 26, score: 0.8 }
      ],
      ms: 120
    }));
    show(model({ state: { status: 'ready', device: 'wasm', loadMs: 2000, species: 1025 }, search }));
    expect(screen.getByText(/Model ready on WebAssembly/)).toBeInTheDocument();
    await userEvent.upload(screen.getByLabelText('Take or choose a photo'), photo());
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ width: 1, height: 1 }), 5);
    const list = await screen.findByRole('list', { name: 'Closest matches' });
    const links = await waitFor(() => {
      const found = Array.from(list.querySelectorAll('a')).map((a) => a.textContent);
      expect(found).toHaveLength(3);
      return found;
    });
    expect(links).toEqual(['pikachu', 'pichu', 'raichu']);
    expect(screen.getByRole('status')).toHaveTextContent('Closest matches, best first (searched in 120 ms).');
    expect(screen.getByRole('img', { name: 'Your photo' })).toBeInTheDocument();
  });

  test('the picker leaves phones the choice between the camera and the photo library', () => {
    show(model({ state: { status: 'ready', device: 'wasm', loadMs: 1, species: 1025 } }));
    const input = screen.getByLabelText('Take or choose a photo');
    expect(input).toHaveAttribute('accept', 'image/*');
    // capture="environment" would open the camera at once and hide the library.
    expect(input).not.toHaveAttribute('capture');
  });

  test('a photo that cannot be read says so', async () => {
    const search = vi.fn(async () => {
      throw new Error('bad image');
    });
    show(model({ state: { status: 'ready', device: 'webgpu', loadMs: 900, species: 1025 }, search }));
    await userEvent.upload(screen.getByLabelText('Take or choose a photo'), photo());
    expect(await screen.findByText('That image could not be read. Try another photo.')).toBeInTheDocument();
  });

  test('a load error is shown and can be reset', async () => {
    const m = model({ state: { status: 'error', message: 'offline' } });
    show(m);
    expect(screen.getByRole('alert')).toHaveTextContent('The model could not load: offline');
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(m.remove).toHaveBeenCalled();
  });
});
