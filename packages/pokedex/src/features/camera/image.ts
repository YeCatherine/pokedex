import type { ImagePixels } from './clip/protocol';

/** Photos are scaled down to this longest side before they leave the page: the models look at 224 px anyway. */
export const MAX_SIDE = 640;

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const canvasOf = (width: number, height: number): { ctx: Canvas2D } => {
  if (typeof OffscreenCanvas !== 'undefined') {
    return { ctx: new OffscreenCanvas(width, height).getContext('2d') as OffscreenCanvasRenderingContext2D };
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return { ctx: canvas.getContext('2d') as CanvasRenderingContext2D };
};

/** The size to draw an image at so its longest side is at most maxSide (never enlarged). */
export const fitWithin = (width: number, height: number, maxSide: number) => {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
};

/**
 * A picked file as RGBA pixels on white, at most maxSide on its longest side.
 * Transparent sprites get the same white background the index was built with.
 */
export const toPixels = async (file: Blob, maxSide = MAX_SIDE): Promise<ImagePixels> => {
  const bitmap = await createImageBitmap(file);
  const { width, height } = fitWithin(bitmap.width, bitmap.height, maxSide);
  const { ctx } = canvasOf(width, height);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const { data } = ctx.getImageData(0, 0, width, height);
  return { data, width, height };
};
