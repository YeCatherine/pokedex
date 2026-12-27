/**
 * The card reader's text engine: Tesseract.js (WebAssembly) in its own
 * worker. This module and everything it loads arrive only after the person
 * opts in on the "Read my card" tab. The worker script and the core are part
 * of the build and cached by the service worker; the language data comes from
 * TESSERACT_LANG_PATH once and stays in IndexedDB, so reading works offline.
 */
import { createWorker, OEM, PSM } from 'tesseract.js';
import workerUrl from 'tesseract.js/dist/worker.min.js?url';
import coreUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url';
import type { OcrLine } from '@pokedex/core';
import type { Language } from '../../../i18n';
import { TESSERACT_LANG_PATH } from '../config';
import { drawWithin, type Drawing } from '../image';
import { CARD_LANGUAGES } from './languages';
import { toOcrLines } from './ocrLines';
import type { Look } from './readCard';

export interface CardEngine {
  read(photo: Blob, look: Look): Promise<OcrLine[]>;
  stop(): void;
}

/** Photos are scaled down to this longest side; larger ones only take longer. */
const MAX_SIDE = 1220;

/**
 * The two looks, chosen on the tuning cards (scripts/card-render.mjs --set
 * tune). `whole`: the full photo as one block of text, with a threshold that
 * adapts to shade and glare. `top`: only the part that holds the name, with
 * one global threshold and no assumed layout. They fail on different cards.
 */
const LOOKS: Record<Look, { share: number; parameters: Record<string, string> }> = {
  whole: { share: 1, parameters: { tessedit_pageseg_mode: PSM.SINGLE_BLOCK, thresholding_method: '2' } },
  top: { share: 0.4, parameters: { tessedit_pageseg_mode: PSM.SPARSE_TEXT, thresholding_method: '0' } }
};

const absolute = (url: string) => new URL(url, window.location.href).href;

export const createEngine = async (language: Language): Promise<CardEngine> => {
  // Tesseract.js reports a failed language download only to errorHandler and
  // leaves createWorker() pending, so the two are raced.
  const worker = await new Promise<Awaited<ReturnType<typeof createWorker>>>((resolve, reject) => {
    const fail = (reason: unknown) => reject(reason instanceof Error ? reason : new Error(String(reason)));
    createWorker(CARD_LANGUAGES[language].code, OEM.LSTM_ONLY, {
      workerPath: absolute(workerUrl),
      corePath: absolute(coreUrl),
      // A same-origin worker, not a blob: the service worker sees its requests.
      workerBlobURL: false,
      ...(TESSERACT_LANG_PATH && { langPath: absolute(TESSERACT_LANG_PATH) }),
      errorHandler: fail
    }).then(resolve, fail);
  });

  let last: { photo: Blob; drawing: Drawing } | undefined;
  const open = async (photo: Blob) => {
    if (last?.photo !== photo) last = { photo, drawing: await drawWithin(photo, MAX_SIDE) };
    return last.drawing;
  };

  const readOnce = async (photo: Blob, look: Look) => {
    const drawing = await open(photo);
    const { share, parameters } = LOOKS[look];
    await worker.setParameters(parameters);
    const image = await drawing.toBlob(Math.round(drawing.height * share));
    const { data } = await worker.recognize(image, {}, { blocks: true });
    const lines = (data.blocks ?? []).flatMap((b) => b.paragraphs).flatMap((p) => p.lines);
    return toOcrLines(lines, drawing, language);
  };

  // One at a time: the parameters above belong to the worker, not to a call.
  let queue: Promise<unknown> = Promise.resolve();
  return {
    read(photo, look) {
      const result = queue.then(() => readOnce(photo, look));
      queue = result.catch(() => undefined);
      return result;
    },
    stop: () => void worker.terminate()
  };
};
