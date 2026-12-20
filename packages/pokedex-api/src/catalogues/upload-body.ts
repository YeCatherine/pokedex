import type { NextFunction, Request, Response } from 'express';

/**
 * JSON bodies for /catalogues, up to `limit` bytes instead of the default
 * 100 kB (an upload carries the whole file as a string). Registered for
 * this path only, before Nest's own parser, which then skips the request.
 * Too large is a 413 with `{ code, message }`, decided from Content-Length
 * when it is sent, else while reading, without holding more than the limit.
 */
export const catalogueBody =
  (limit: number) =>
  (req: Request, res: Response, next: NextFunction): void => {
    const parsed = req as Request & { _body?: boolean };
    if (parsed._body || req.method !== 'POST' || !/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
      next();
      return;
    }
    const tooLarge = () => {
      res.setHeader('Cache-Control', 'no-store');
      res.status(413).json({ code: 'too_large', message: `The upload is larger than ${limit.toLocaleString('en')} bytes.` });
    };
    if (Number(req.headers['content-length']) > limit) {
      tooLarge();
      req.resume();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    req.on('data', (chunk: Buffer) => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        done = true;
        chunks.length = 0;
        tooLarge();
      } else chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      try {
        req.body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        parsed._body = true;
        next();
      } catch {
        res.setHeader('Cache-Control', 'no-store');
        res.status(400).json({ code: 'bad_json', message: 'The request body is not valid JSON.' });
      }
    });
    req.on('error', (error) => {
      if (!done) next(error);
      done = true;
    });
  };
