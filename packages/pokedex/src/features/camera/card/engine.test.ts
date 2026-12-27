import { createWorker } from 'tesseract.js';
import { createEngine } from './engine';
import { drawWithin } from '../image';

vi.mock('tesseract.js', () => ({
  createWorker: vi.fn(),
  OEM: { LSTM_ONLY: 1 },
  PSM: { SINGLE_BLOCK: '6', SPARSE_TEXT: '11' }
}));
vi.mock('../image', () => ({
  drawWithin: vi.fn(async () => ({
    width: 900,
    height: 1200,
    pixels: vi.fn(),
    toBlob: async (rows: number) => new Blob(['x'.repeat(rows)])
  }))
}));

const page = (text: string) => ({
  data: {
    blocks: [
      {
        paragraphs: [
          {
            lines: [
              {
                text,
                confidence: 90,
                bbox: { x0: 90, y0: 120, x1: 450, y1: 180 },
                words: [{ bbox: { x0: 90, y0: 120, x1: 450, y1: 180 } }]
              }
            ]
          }
        ]
      }
    ]
  }
});

/** A Tesseract worker double that records the order of its calls. */
const tesseract = () => {
  const calls: string[] = [];
  const worker = {
    setParameters: vi.fn(async (p: Record<string, string>) => void calls.push(`mode ${p.tessedit_pageseg_mode}`)),
    recognize: vi.fn(async (image: Blob) => {
      calls.push(`read ${image.size} rows`);
      return page('Pikachu');
    }),
    terminate: vi.fn(async () => undefined)
  };
  vi.mocked(createWorker).mockResolvedValue(worker as never);
  return { worker, calls };
};

beforeEach(() => vi.clearAllMocks());

test('loads the engine from this site, and one language', async () => {
  tesseract();
  await createEngine('ja');
  const [language, , options] = vi.mocked(createWorker).mock.calls[0];
  expect(language).toBe('jpn');
  expect(new URL(options?.workerPath ?? '').origin).toBe(window.location.origin);
  expect(new URL(options?.corePath ?? '').origin).toBe(window.location.origin);
  expect(options?.workerBlobURL).toBe(false);
});

test('reads the whole photo, or only the top, with that look’s settings, in fractions of the photo', async () => {
  const { calls } = tesseract();
  const engine = await createEngine('en');
  const photo = new Blob(['photo']);
  const lines = await engine.read(photo, 'whole');
  expect(lines).toEqual([{ text: 'Pikachu', confidence: 0.9, box: { x: 0.1, y: 0.1, w: 0.4, h: 0.05 } }]);
  // The top is cut from the same drawing, so its boxes are still fractions of the whole photo.
  expect(await engine.read(photo, 'top')).toEqual(lines);
  expect(calls).toEqual(['mode 6', 'read 1200 rows', 'mode 11', 'read 480 rows']);
  expect(drawWithin).toHaveBeenCalledTimes(1);
});

test('reads asked for together run one after the other, and a failed one does not block the next', async () => {
  const { calls, worker } = tesseract();
  worker.recognize.mockRejectedValueOnce(new Error('bad image'));
  const engine = await createEngine('en');
  const first = engine.read(new Blob(['a']), 'whole');
  const second = engine.read(new Blob(['b']), 'top');
  await expect(first).rejects.toThrow('bad image');
  await expect(second).resolves.toHaveLength(1);
  expect(calls).toEqual(['mode 6', 'mode 11', 'read 480 rows']);
});

test('a page without text gives no lines', async () => {
  const { worker } = tesseract();
  worker.recognize.mockResolvedValueOnce({ data: { blocks: null } } as never);
  await expect((await createEngine('en')).read(new Blob(), 'whole')).resolves.toEqual([]);
});

test('a failed language download is an error, although Tesseract.js leaves its promise open', async () => {
  vi.mocked(createWorker).mockImplementation((_language, _oem, options) => {
    options?.errorHandler?.('Network error while fetching');
    return new Promise(() => undefined);
  });
  await expect(createEngine('en')).rejects.toThrow('Network error while fetching');
});

test('stop ends the worker', async () => {
  const { worker } = tesseract();
  (await createEngine('en')).stop();
  expect(worker.terminate).toHaveBeenCalled();
});
