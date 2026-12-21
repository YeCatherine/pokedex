import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import type { Request } from 'express';

/** The header a browser keeps its client id in, both ways. */
export const CLIENT_HEADER = 'x-pokedex-client';
/** The header that names a client's catalogue namespace to the search service. */
export const OWNER_HEADER = 'x-catalogue-owner';

const FORMAT = /^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}$/;

/**
 * Opaque client ids for "bring your own catalogue" (docs/adr/0011-catalogues-per-client.md).
 *
 * An id is `<base>.<mac>`: base is derived from the caller's address with a
 * server secret, mac signs base, so a client cannot mint or guess another
 * client's id, and neither part reveals the address. A request with a valid
 * id keeps it (from any address); one without, or with an id this server did
 * not sign, gets the id of its own address. The search service sees only a
 * hash of the id (`owner`), never the id or the address.
 */
export class ClientIds {
  private readonly secret: Buffer;

  /** @param secret CLIENT_ID_SECRET; empty means a random one, so ids last as long as this process. */
  constructor(secret: string) {
    this.secret = secret ? Buffer.from(secret) : randomBytes(32);
  }

  private mac(text: string): string {
    return createHmac('sha256', this.secret).update(text).digest('base64url').slice(0, 22);
  }

  private valid(id: string): boolean {
    if (!FORMAT.test(id)) return false;
    const [base, mac] = id.split('.');
    return timingSafeEqual(Buffer.from(mac), Buffer.from(this.mac(`id:${base}`)));
  }

  /** The id this request acts as: the one it sent when this server signed it, else its address's. */
  of(req: Request): string {
    const sent = req.headers[CLIENT_HEADER];
    if (typeof sent === 'string' && this.valid(sent)) return sent;
    const base = this.mac(`ip:${req.ip ?? 'unknown'}`);
    return `${base}.${this.mac(`id:${base}`)}`;
  }

  /** The namespace the search service files this client's catalogues under. */
  owner(id: string): string {
    return createHmac('sha256', this.secret).update(`owner:${id}`).digest('hex').slice(0, 32);
  }
}
