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

export interface Drawing {
  width: number;
  height: number;
  pixels(): ImagePixels;
  /** The top `height` rows as a PNG (all of it by default). */
  toBlob(height?: number): Promise<Blob>;
}

/** A picked file drawn on white, at most maxSide on its longest side. */
export const drawWithin = async (file: Blob, maxSide: number): Promise<Drawing> => {
  const bitmap = await createImageBitmap(file);
  const { width, height } = fitWithin(bitmap.width, bitmap.height, maxSide);
  const { ctx } = canvasOf(width, height);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return {
    width,
    height,
    pixels: () => ({ data: ctx.getImageData(0, 0, width, height).data, width, height }),
    toBlob: (rows = height) => {
      const { ctx: part } = canvasOf(width, rows);
      part.drawImage(ctx.canvas, 0, 0);
      const { canvas } = part;
      if ('convertToBlob' in canvas) return canvas.convertToBlob({ type: 'image/png' });
      return new Promise((resolve, reject) =>
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('could not draw the photo'))), 'image/png')
      );
    }
  };
};

/**
 * A picked file as RGBA pixels on white, at most maxSide on its longest side.
 * Transparent sprites get the same white background the index was built with.
 */
export const toPixels = async (file: Blob, maxSide = MAX_SIDE): Promise<ImagePixels> =>
  (await drawWithin(file, maxSide)).pixels();
