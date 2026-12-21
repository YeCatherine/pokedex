import { Body, Controller, Get, HttpCode, HttpException, HttpStatus, Inject, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { ApiConfig } from '../config';
import { badRequest as bad } from '../bad-request';
import { sendEvents } from '../search/search-stream.controller';
import { API_CONFIG } from '../tokens';
import { CatalogueClient, CatalogueInfo, CatalogueMapping, CatalogueSearch, CatalogueUpload } from './catalogue.client';
import { CLIENT_HEADER, ClientIds } from './client-id';

const ID = /^c[0-9a-f]{15}$/;
type Body = Record<string, unknown>;

const object = (raw: unknown): Body => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw bad('Send a JSON object.');
  return raw as Body;
};

const names = (value: unknown, field: string): string[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 40 || !value.every((v) => typeof v === 'string' && v.length > 0 && v.length <= 200))
    throw bad(`mapping.${field} must be a list of column names`);
  return value as string[];
};

const mapping = (raw: unknown): CatalogueMapping | undefined => {
  if (raw === undefined || raw === null) return undefined;
  const m = object(raw);
  if (typeof m.name !== 'string' || !m.name) throw bad('mapping.name must name a column');
  if (m.id !== undefined && m.id !== null && (typeof m.id !== 'string' || !m.id)) throw bad('mapping.id must name a column or be null');
  return {
    id: (m.id as string | undefined) ?? null,
    name: m.name,
    text: names(m.text, 'text'),
    numeric: names(m.numeric, 'numeric'),
    categorical: names(m.categorical, 'categorical')
  };
};

const catalogueId = (id: string): string => {
  if (!ID.test(id)) throw bad('Not a catalogue id');
  return id;
};

const question = (raw: unknown): { q: string; first: number } => {
  const body = object(raw ?? {});
  const q = typeof body.q === 'string' ? body.q.trim() : '';
  if (q.length < 1 || q.length > 200) throw bad('q must be 1 to 200 characters');
  const first = body.first === undefined ? 10 : Number(body.first);
  if (!Number.isInteger(first) || first < 1 || first > 30) throw bad('first must be an integer between 1 and 30');
  return { q, first };
};

/**
 * Bring your own catalogue: upload a CSV or JSON of items, see how its
 * columns were read and which rows had problems, then search and ask it,
 * with the answer streamed like /search/stream. The search service holds
 * the index; this API validates, limits and relays, in the caller's trace.
 *
 * Catalogues are per client: every response carries the caller's opaque
 * client id in `X-Pokedex-Client` (send it back to keep the same catalogues
 * from another address), and the service only answers for that client's
 * namespace (docs/adr/0011-catalogues-per-client.md).
 */
@Controller('catalogues')
export class CataloguesController {
  constructor(
    private readonly catalogues: CatalogueClient,
    private readonly clients: ClientIds,
    @Inject(API_CONFIG) private readonly config: ApiConfig
  ) {}

  /** The caller's namespace, with its client id echoed so the browser can keep it. */
  private owner(req: Request, res: Response): string {
    const id = this.clients.of(req);
    res.setHeader(CLIENT_HEADER, id);
    return this.clients.owner(id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  upload(@Body() raw: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<CatalogueInfo> {
    const owner = this.owner(req, res);
    const body = object(raw);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 1 || name.length > 80) throw bad('name must be 1 to 80 characters');
    if (typeof body.content !== 'string' || !body.content.trim()) throw bad('content must be the file as text');
    const bytes = Buffer.byteLength(body.content, 'utf8');
    if (bytes > this.config.catalogueMaxBytes) {
      throw new HttpException(
        { code: 'too_large', message: `The file is ${bytes.toLocaleString('en')} bytes; the limit is ${this.config.catalogueMaxBytes.toLocaleString('en')} bytes.` },
        HttpStatus.PAYLOAD_TOO_LARGE
      );
    }
    if (body.format !== undefined && body.format !== 'csv' && body.format !== 'json') throw bad('format must be csv or json');
    const upload: CatalogueUpload = { name, content: body.content };
    if (body.format) upload.format = body.format as 'csv' | 'json';
    const m = mapping(body.mapping);
    if (m) upload.mapping = m;
    return this.catalogues.upload(upload, owner, req.headers.traceparent);
  }

  @Get(':id')
  info(@Param('id') id: string, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<CatalogueInfo> {
    const owner = this.owner(req, res);
    return this.catalogues.info(catalogueId(id), owner, req.headers.traceparent);
  }

  @Post(':id/search')
  @HttpCode(HttpStatus.OK)
  search(@Param('id') id: string, @Body() raw: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<CatalogueSearch> {
    const owner = this.owner(req, res);
    const { q, first } = question(raw);
    const answer = object(raw ?? {}).answer === true;
    return this.catalogues.find(catalogueId(id), owner, q, first, answer, req.headers.traceparent);
  }

  @Post(':id/search/stream')
  async stream(@Param('id') id: string, @Body() raw: unknown, @Req() req: Request, @Res() res: Response): Promise<void> {
    const owner = this.owner(req, res);
    const cid = catalogueId(id);
    const { q, first } = question(raw);
    const abort = new AbortController();
    await sendEvents(res, abort, this.catalogues.stream(cid, owner, q, first, req.headers.traceparent, abort));
  }
}
