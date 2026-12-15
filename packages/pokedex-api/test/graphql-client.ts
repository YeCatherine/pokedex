import type { INestApplication } from '@nestjs/common';
import inject from 'light-my-request';

export interface GraphQLReply {
  status: number;
  headers: Record<string, string | string[] | number | undefined>;
  body: {
    data?: Record<string, any> | null;
    errors?: Array<{ message: string; path?: Array<string | number>; extensions?: { code?: string } }>;
  };
}

/** POSTs a GraphQL request straight into the app's HTTP handler (no socket). */
export const graphqlClient = (app: INestApplication) => {
  const handler = app.getHttpAdapter().getInstance();
  return async (query: unknown, variables?: Record<string, unknown>, remoteAddress = '127.0.0.1'): Promise<GraphQLReply> => {
    const res = await inject(handler, {
      method: 'POST',
      url: '/graphql',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify(query === undefined ? { variables } : { query, variables }),
      remoteAddress
    });
    return { status: res.statusCode, headers: res.headers, body: res.json() };
  };
};
