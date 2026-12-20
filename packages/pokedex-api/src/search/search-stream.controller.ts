import { BadRequestException, Body, Controller, HttpException, HttpStatus, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { GraphQLError } from 'graphql';
import { SearchClient, SearchRefine } from './search.client';

interface StreamRequest {
  q: string;
  first: number;
  filter: SearchRefine | null;
}

const parse = (raw: unknown): StreamRequest => {
  const body = (raw ?? {}) as Record<string, unknown>;
  const q = typeof body.q === 'string' ? body.q.trim() : '';
  if (q.length < 1 || q.length > 200) throw new BadRequestException('q must be 1 to 200 characters');
  const first = body.first === undefined ? 10 : Number(body.first);
  if (!Number.isInteger(first) || first < 1 || first > 30) throw new BadRequestException('first must be an integer between 1 and 30');
  const filter = body.filter ?? null;
  if (filter !== null && (typeof filter !== 'object' || Array.isArray(filter))) throw new BadRequestException('filter must be an object');
  return { q, first, filter: filter as SearchRefine | null };
};

/**
 * POST /search/stream: the search hits at once, then the answer as the model
 * writes it, as server-sent events (`hits`, `delta`, `final`). The same
 * data as the GraphQL `search` field, camelCase. When the browser goes away
 * the request to the search service is aborted, so the model stops.
 */
@Controller('search')
export class SearchStreamController {
  constructor(private readonly search: SearchClient) {}

  @Post('stream')
  async stream(@Body() raw: unknown, @Req() req: Request, @Res() res: Response): Promise<void> {
    const { q, first, filter } = parse(raw);
    const abort = new AbortController();
    let gone = false;
    res.on('close', () => {
      if (res.writableEnded) return;
      gone = true;
      abort.abort();
    });
    let started = false;
    try {
      for await (const { event, data } of this.search.stream(q, first, req.headers.traceparent, { filter, abort })) {
        if (!started) {
          res.status(200);
          res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-Accel-Buffering', 'no');
          res.flushHeaders();
          started = true;
        }
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    } catch (error) {
      if (gone) return;
      if (!started) {
        const message = error instanceof Error ? error.message : 'Search is unreachable';
        const code = error instanceof GraphQLError ? String(error.extensions.code ?? 'SEARCH_UNAVAILABLE') : 'SEARCH_UNAVAILABLE';
        throw new HttpException({ error: message, code }, HttpStatus.SERVICE_UNAVAILABLE);
      }
      // The hits are already on the page: end with no answer rather than a broken stream.
      res.write(`event: final\ndata: ${JSON.stringify({ answer: null, answerStatus: 'unavailable' })}\n\n`);
    }
    res.end();
  }
}
