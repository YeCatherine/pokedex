import { BadRequestException, Controller, Get, Header, Param, Query } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { PokeApiClient } from '../upstream/pokeapi.client';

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

/** PokeAPI v2-compatible routes consumed by the Pokédex app. */
@Controller('api/v2')
export class PokedexController {
  constructor(private readonly client: PokeApiClient) {}

  @Get('pokemon-species')
  @Header('Cache-Control', 'public, max-age=300')
  listSpecies(@Query('limit') limit?: string, @Query('offset') offset?: string) {
    const l = int(limit, 20, 1, 2000, 'limit');
    const o = int(offset, 0, 0, 100000, 'offset');
    return this.client.fetch('pokemon-species-list', `pokemon-species?limit=${l}&offset=${o}`);
  }

  @Get('pokemon-species/:key')
  @Header('Cache-Control', 'public, max-age=300')
  species(@Param('key') raw: string) {
    return this.client.fetch('pokemon-species', `pokemon-species/${key(raw)}`);
  }

  @Get('pokemon/:key')
  @Header('Cache-Control', 'public, max-age=300')
  pokemon(@Param('key') raw: string) {
    return this.client.fetch('pokemon', `pokemon/${key(raw)}`);
  }

  @Get('move/:key')
  @Header('Cache-Control', 'public, max-age=300')
  move(@Param('key') raw: string) {
    return this.client.fetch('move', `move/${key(raw)}`);
  }

  @Get('evolution-chain/:id')
  @Header('Cache-Control', 'public, max-age=300')
  evolutionChain(@Param('id') raw: string) {
    return this.client.fetch('evolution-chain', `evolution-chain/${int(raw, 0, 1, 100000, 'id')}`);
  }

  @Get('language')
  @Header('Cache-Control', 'public, max-age=300')
  languages() {
    return this.client.fetch('language-list', 'language?limit=100');
  }
}

@Controller('health')
@SkipThrottle()
export class HealthController {
  @Get()
  health() {
    return { status: 'ok' };
  }
}
