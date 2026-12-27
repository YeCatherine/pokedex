import { forgetCameraFiles } from '../cachePolicy';

/** Where Tesseract.js keeps language data (idb-keyval's default database; nothing else in the app uses it). */
const LANGUAGE_DATABASE = 'keyval-store';

/** Deletes the reader's program files and every language's text data from this device. */
export const forgetReader = async (): Promise<void> => {
  await forgetCameraFiles('reader');
  if (typeof indexedDB === 'undefined') return;
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(LANGUAGE_DATABASE);
    // Blocked: another tab still reads cards; the data goes when that tab closes.
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });
};
