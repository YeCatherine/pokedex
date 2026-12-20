import { BadRequestException, Controller, Get, Header, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { SkipThrottle } from '@nestjs/throttler';
import { PokeApiClient, UpstreamRead } from '../upstream/pokeapi.client';
import type { Resource } from '../upstream/validators';
import { ReadinessService } from '../health/readiness';

const KEY = /^[a-z0-9-]{1,64}$/;

/** Lower-cases and validates a name/id path parameter before it reaches the upstream URL. */
const key = (raw: string): string => {
  const value = String(raw).toLowerCase();
  if (!KEY.test(value)) throw new BadRequestException('Use a numeric id or a lowercase name (a-z, 0-9, -)');
  return value;
};

const int = (raw: string | undefined, fallback: number, min: number, max: number, name: string): number => {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new BadRequestException(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
};

/**
 * A stale copy (served because the upstream is failing or slow) must not be
 * cached downstream as if it were fresh: it goes out with no-store, an
 * `X-Cache: stale` marker and its age.
 */
const send = (res: Response, read: UpstreamRead): unknown => {
  if (read.stale) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Cache', 'stale');
    res.setHeader('Age', String(read.ageSeconds));
  }
  return read.data;
};

/** PokeAPI v2-compatible routes consumed by the Pokédex app. */
@Controller('api/v2')
export class PokedexController {
  constructor(private readonly client: PokeApiClient) {}

  private async get(res: Response, resource: Resource, path: string): Promise<unknown> {
    return send(res, await this.client.read(resource, path));
  }

  @Get('pokemon-species')
  @Header('Cache-Control', 'public, max-age=300')
  listSpecies(@Res({ passthrough: true }) res: Response, @Query('limit') limit?: string, @Query('offset') offset?: string) {
    const l = int(limit, 20, 1, 2000, 'limit');
    const o = int(offset, 0, 0, 100000, 'offset');
    return this.get(res, 'pokemon-species-list', `pokemon-species?limit=${l}&offset=${o}`);
  }

  @Get('pokemon-species/:key')
  @Header('Cache-Control', 'public, max-age=300')
  species(@Res({ passthrough: true }) res: Response, @Param('key') raw: string) {
    return this.get(res, 'pokemon-species', `pokemon-species/${key(raw)}`);
  }

  @Get('pokemon/:key')
  @Header('Cache-Control', 'public, max-age=300')
  pokemon(@Res({ passthrough: true }) res: Response, @Param('key') raw: string) {
    return this.get(res, 'pokemon', `pokemon/${key(raw)}`);
  }

  @Get('move/:key')
  @Header('Cache-Control', 'public, max-age=300')
  move(@Res({ passthrough: true }) res: Response, @Param('key') raw: string) {
    return this.get(res, 'move', `move/${key(raw)}`);
  }

  @Get('evolution-chain/:id')
  @Header('Cache-Control', 'public, max-age=300')
  evolutionChain(@Res({ passthrough: true }) res: Response, @Param('id') raw: string) {
    return this.get(res, 'evolution-chain', `evolution-chain/${int(raw, 0, 1, 100000, 'id')}`);
  }

  @Get('language')
  @Header('Cache-Control', 'public, max-age=300')
  languages(@Res({ passthrough: true }) res: Response) {
    return this.get(res, 'language-list', 'language?limit=100');
  }
}

@Controller('health')
@SkipThrottle()
export class HealthController {
  constructor(private readonly readiness: ReadinessService) {}

  /** Liveness: the process answers. */
  @Get()
  health() {
    return { status: 'ok' };
  }

  /** Readiness of the services behind the gateway (search, drops), never cached. */
  @Get('ready')
  @Header('Cache-Control', 'no-store')
  ready() {
    return this.readiness.check();
  }
}
