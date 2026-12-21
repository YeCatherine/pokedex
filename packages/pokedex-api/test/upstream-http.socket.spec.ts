import { createServer, IncomingMessage, Server, ServerResponse } from "http";
import { AddressInfo } from "net";
import {
  AxiosUpstreamHttp,
  UpstreamTimeoutError,
} from "../src/upstream/upstream-http";

/**
 * The real axios transport against a loopback server: no mocks, so an axios
 * upgrade that changes header objects or timeout error codes shows up here.
 */
describe("AxiosUpstreamHttp over a real socket", () => {
  let server: Server;
  let base: string;
  let handler: (req: IncomingMessage, res: ServerResponse) => void;

  beforeAll(async () => {
    server = createServer((req, res) => handler(req, res));
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("returns status, parsed JSON and Retry-After without throwing on 429", async () => {
    let accept: string | undefined;
    handler = (req, res) => {
      accept = req.headers.accept;
      res.writeHead(429, {
        "Content-Type": "application/json",
        "Retry-After": "12",
      });
      res.end(JSON.stringify({ detail: "slow down" }));
    };
    const res = await new AxiosUpstreamHttp().get(`${base}/x`, 2000);
    expect(res).toEqual({
      status: 429,
      data: { detail: "slow down" },
      retryAfter: "12",
    });
    expect(accept).toBe("application/json");
  });

  it("leaves retryAfter undefined when the header is absent", async () => {
    handler = (_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"ok":true}');
    };
    await expect(
      new AxiosUpstreamHttp().get(`${base}/x`, 2000),
    ).resolves.toEqual({
      status: 200,
      data: { ok: true },
      retryAfter: undefined,
    });
  });

  it("turns a server that never answers into UpstreamTimeoutError", async () => {
    handler = () => {
      // Hold the request open: only the client timeout can end it.
    };
    await expect(
      new AxiosUpstreamHttp().get(`${base}/slow`, 50),
    ).rejects.toBeInstanceOf(UpstreamTimeoutError);
  });

  it("rethrows a refused connection as is", async () => {
    const closed = createServer();
    await new Promise<void>((resolve) =>
      closed.listen(0, "127.0.0.1", resolve),
    );
    const port = (closed.address() as AddressInfo).port;
    await new Promise<void>((resolve) => closed.close(() => resolve()));
    await expect(
      new AxiosUpstreamHttp().get(`http://127.0.0.1:${port}/x`, 2000),
    ).rejects.toMatchObject({
      code: "ECONNREFUSED",
    });
  });
});
