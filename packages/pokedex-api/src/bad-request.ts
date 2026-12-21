import { BadRequestException } from '@nestjs/common';

/** A refused request in the one shape every REST and stream route answers with: `{ code, message }`. */
export const badRequest = (message: string): BadRequestException => new BadRequestException({ code: 'bad_request', message });
