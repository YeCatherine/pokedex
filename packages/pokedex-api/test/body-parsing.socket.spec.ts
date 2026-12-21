import type { INestApplication } from "@nestjs/common";
import type { IncomingMessage } from "http";
import { request } from "http";
import { createApp } from "../src/create-app";
import { loadConfig } from "../src/config";
import { jsonNotYetParsed } from "../src/catalogues/upload-body";
import type { FetchLike } from "../src/search/search.client";
import { BASE, FakeUpstream } from "./fake-upstream";

/**
 * JSON bodies over a real socket: a real IncomingMessage, not an injected
 * one, so this is the parser chain production runs. An upload is read once
 * by catalogueBody and must not be read again by the app-wide JSON parser;
 * every other route still gets its JSON body parsed.
 */
describe("JSON bodies over a real socket", () => {
  let app: INestApplication;
  let port: number;
  const uploads: unknown[] = [];
  const search: FetchLike = async (_url, init) => {
    uploads.push(init.body ? JSON.parse(init.body) : undefined);
    return {
      status: 201,
      json: async () => ({ id: "c0123456789abcde", name: "big", rows: 1 }),
      body: null,
    };
  };

  beforeAll(async () => {
    app = await createApp(
      loadConfig({
        POKEAPI_UPSTREAM_URL: BASE,
        SEARCH_SERVICE_URL: "http://search.test",
      }),
      new FakeUpstream(),
      search,
    );
    await app.listen(0, "127.0.0.1");
    port = (app.getHttpServer().address() as { port: number }).port;
  });

  afterAll(async () => app?.close());

  const post = (path: string, body: string, contentType = "application/json") =>
    new Promise<{ status: number; json: unknown }>((resolve, reject) => {
      const req = request(
        {
          host: "127.0.0.1",
          port,
          path,
          method: "POST",
          headers: { "content-type": contentType },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () =>
            resolve({
              status: res.statusCode ?? 0,
              json: JSON.parse(Buffer.concat(chunks).toString("utf8")),
            }),
          );
        },
      );
      req.on("error", reject);
      req.end(body);
    });

  it("takes an upload far above 100 kB, read once by the catalogue parser", async () => {
    const content = "name\n" + "a tent\n".repeat(60_000);
    const res = await post(
      "/catalogues",
      JSON.stringify({ name: "big", content }),
    );
    expect(res.status).toBe(201);
    expect((uploads[uploads.length - 1] as { content: string }).content).toHaveLength(
      content.length,
    );
  });

  it("answers bad JSON on an upload with its own 400", async () => {
    await expect(post("/catalogues", '{"name":')).resolves.toEqual({
      status: 400,
      json: {
        code: "bad_json",
        message: "The request body is not valid JSON.",
      },
    });
  });

  it("still parses JSON bodies on the other routes (with a charset too)", async () => {
    const res = await post(
      "/graphql",
      JSON.stringify({ query: "{ __typename }" }),
      "application/json; charset=utf-8",
    );
    expect(res).toEqual({
      status: 200,
      json: { data: { __typename: "Query" } },
    });
  });
});

describe("jsonNotYetParsed (the app-wide JSON parser type test)", () => {
  const req = (contentType: string | undefined, parsed = false) =>
    ({
      headers: contentType === undefined ? {} : { "content-type": contentType },
      ...(parsed ? { _body: true } : {}),
    }) as unknown as IncomingMessage;

  it("takes application/json, with or without parameters, in any case", () => {
    expect(jsonNotYetParsed(req("application/json"))).toBe(true);
    expect(jsonNotYetParsed(req("Application/JSON; charset=utf-8"))).toBe(true);
  });

  it("skips a request the catalogue parser already read", () => {
    expect(jsonNotYetParsed(req("application/json", true))).toBe(false);
  });

  it("skips other media types and requests without one", () => {
    expect(jsonNotYetParsed(req("text/plain"))).toBe(false);
    expect(jsonNotYetParsed(req("application/x-www-form-urlencoded"))).toBe(
      false,
    );
    expect(jsonNotYetParsed(req(undefined))).toBe(false);
  });
});
