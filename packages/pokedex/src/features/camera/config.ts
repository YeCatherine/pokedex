/**
 * Build settings for the Camera page. The defaults serve the shipped index
 * and fetch the model from huggingface.co; offline fixtures and tests point
 * both at a local server.
 */
export const CLIP_INDEX_URL: string =
  import.meta.env.VITE_CLIP_INDEX_URL || `${import.meta.env.BASE_URL}clip-index.bin`;

/** Where Transformers.js fetches model files ("{host}{model}/..."); empty means huggingface.co. */
export const CLIP_MODEL_HOST: string = import.meta.env.VITE_CLIP_MODEL_HOST || '';

/**
 * Where Tesseract.js fetches "{language}.traineddata.gz"; empty means its
 * published data on cdn.jsdelivr.net (the same files, one package per language).
 */
export const TESSERACT_LANG_PATH: string = import.meta.env.VITE_TESSERACT_LANG_PATH || '';
