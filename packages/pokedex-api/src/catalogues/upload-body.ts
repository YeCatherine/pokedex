import type { IncomingMessage } from 'http';
import type { NextFunction, Request, Response } from 'express';

/**
 * The `type` test of the app-wide JSON parser: application/json, unless
 * catalogueBody already read the request. Express 5's body-parser no longer
 * skips a request another parser read (`req._body`), and reading the drained
 * stream again would fail, so the app mounts its JSON parser with this test.
 */
export const jsonNotYetParsed = (req: IncomingMessage): boolean =>
  !(req as IncomingMessage & { _body?: boolean })._body &&
  (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() === 'application/json';

/**
 * JSON bodies for /catalogues, up to `limit` bytes instead of the default
 * 100 kB (an upload carries the whole file as a string). Registered for
 * this path only, before the app-wide JSON parser, which then skips the
 * request (see jsonNotYetParsed).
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
