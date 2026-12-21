import { Body, Controller, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { badRequest } from '../bad-request';
import { sendEvents } from '../search/search-stream.controller';
import { AgentClient, agentUnavailable } from './agent.client';

const question = (raw: unknown): string => {
  const body = (raw ?? {}) as Record<string, unknown>;
  const q = typeof body.q === 'string' ? body.q.trim() : '';
  if (q.length < 1 || q.length > 200) throw badRequest('q must be 1 to 200 characters');
  return q;
};

/**
 * POST /agent/stream: a question answered by a bounded loop of catalogue
 * tools in the search service, as server-sent events (`plan`, `tool_call`,
 * `tool_result`, `delta`, `final`), camelCase. Same limits and abort as
 * /search/stream: the browser going away stops the service's loop.
 */
@Controller('agent')
export class AgentController {
  constructor(private readonly agent: AgentClient) {}

  @Post('stream')
  async stream(@Body() raw: unknown, @Req() req: Request, @Res() res: Response): Promise<void> {
    const q = question(raw);
    const abort = new AbortController();
    await sendEvents(res, abort, this.agent.stream(q, req.headers.traceparent, abort), agentUnavailable());
  }
}
