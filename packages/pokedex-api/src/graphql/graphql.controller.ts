import { Body, Controller, Header, HttpCode, Post } from '@nestjs/common';
import { GraphQLService } from './graphql.service';

/** POST /graphql — catalog and detail queries (see schema.graphql). */
@Controller('graphql')
export class GraphQLController {
  constructor(private readonly graphql: GraphQLService) {}

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  execute(@Body() body: unknown) {
    return this.graphql.handle(body);
  }
}
