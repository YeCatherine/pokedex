import { Body, Controller, Header, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { GraphQLService, ReadBudgetExceeded } from './graphql.service';

/** POST /graphql — catalog and detail queries (see schema.graphql). */
@Controller('graphql')
export class GraphQLController {
  constructor(private readonly graphql: GraphQLService) {}

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async execute(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      const traceparent = req.headers.traceparent;
      return await this.graphql.handle(body, req.ip ?? 'unknown', typeof traceparent === 'string' ? traceparent : undefined);
    } catch (error) {
      if (error instanceof ReadBudgetExceeded) {
        res.setHeader('Retry-After', String(error.retryAfterSeconds));
        res.setHeader('Cache-Control', 'no-store');
      }
      throw error;
    }
  }
}
