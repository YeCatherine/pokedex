# @pokedex/mcp

The Pokédex as a [Model Context Protocol](https://modelcontextprotocol.io) server, so any MCP client (Claude Desktop,
Claude Code, Cursor, a local model) can use the catalogue. It mirrors the app's agent mode with five **read-only** tools
and holds no data of its own: every call is a typed GraphQL request to `pokedex-api`, sent with the same client and
queries the web and mobile apps use (`@pokedex/core`).

| Tool                | What it does                                                                               | Gateway query |
| ------------------- | ------------------------------------------------------------------------------------------ | ------------- |
| `search_creatures`  | Natural-language search: types, moves, abilities, stats, evolutions, misspelled names      | `search`      |
| `describe_creature` | Find a creature from a description of its looks                                            | `describe`    |
| `get_species`       | One creature by name or number: types, abilities, base stats, size, moves, localized names | `pokemon`     |
| `compare_species`   | Two or three creatures stat by stat, and which is higher on each                           | `pokemons`    |
| `drops_nearby`      | What dropped near a latitude/longitude in the current 15-minute window, nearest first      | `dropsNearby` |

Every tool has an input and an output schema, is annotated `readOnlyHint: true`, and reports gateway failures as tool
errors (`unavailable: …`, `network: …`) instead of protocol errors. Catching a drop is deliberately not exposed.

## Run it

```sh
pnpm dev                                          # the stack: gateway on :5204
pnpm --silent --filter @pokedex/mcp start                      # stdio, live gateway (POKEDEX_GRAPHQL_URL to change it)
pnpm --filter @pokedex/mcp start -- --http --port 7260           # Streamable HTTP on http://127.0.0.1:7260/mcp
POKEDEX_MCP_FIXTURES=1 pnpm --silent --filter @pokedex/mcp start # no stack: the 30 offline fixture creatures
```

The HTTP transport keeps a session per client (`Mcp-Session-Id`), listens on 127.0.0.1 only and refuses requests whose
`Host` is not that address (DNS rebinding). On stdio, stdout carries only protocol messages and logs go to stderr; that is why `--silent` is there, without it pnpm prints its own banner on stdout.

## Add it to an MCP client

Over stdio (Claude Desktop's `claude_desktop_config.json`, Cursor's `mcp.json`); use absolute paths:

```json
{
  "mcpServers": {
    "pokedex": {
      "command": "/path/to/pokedex/node_modules/.bin/vite-node",
      "args": ["/path/to/pokedex/packages/pokedex-mcp/src/cli.ts"],
      "env": { "POKEDEX_GRAPHQL_URL": "http://127.0.0.1:5204/graphql" }
    }
  }
}
```

Over HTTP, with the server started with `--http`:

```json
{ "mcpServers": { "pokedex": { "url": "http://127.0.0.1:7260/mcp" } } }
```

In Claude Code: `claude mcp add --transport http pokedex http://127.0.0.1:7260/mcp`.

To look at it by hand, the MCP Inspector's CLI mode works against either transport:

```sh
npx @modelcontextprotocol/inspector --cli -e POKEDEX_MCP_FIXTURES=1 --method tools/list -- node_modules/.bin/vite-node packages/pokedex-mcp/src/cli.ts
npx @modelcontextprotocol/inspector --cli http://127.0.0.1:7260/mcp --method tools/call --tool-name get_species --tool-arg name=pikachu
```

## Tests

`pnpm --filter @pokedex/mcp test` runs the contract tests (tool list and schemas, a happy and an error path per tool),
both transports, the live gateway path against a stand-in gateway, and the eval's scoring. They use the fixture
gateway, so no stack is needed.

## Tool-use eval

How often does a model pick the right tool with the right arguments? `evals/prompts.json` holds 120 prompts: 100
requests with the expected tool and arguments, and 20 traps that should get no tool call (write requests this server
cannot do, out-of-scope chat, requests too vague to act on). The runner sends each prompt to a local model through
Ollama tool calling, with the tool list read from the server, scores the first tool call and sends it to the fixture
server to check that the server accepts it.

```sh
ollama pull qwen3:1.7b
pnpm --filter @pokedex/mcp run eval -- --model qwen3:1.7b --out /tmp/pokedex-mcp-eval
pnpm --filter @pokedex/mcp run eval -- --model qwen3.8 --subset every3 --out /tmp/pokedex-mcp-eval
pnpm --filter @pokedex/mcp run eval -- --report --out /tmp/pokedex-mcp-eval   # rewrites evals/results.md
```

Results, with 95% intervals and a per-tool confusion table: [evals/results.md](evals/results.md).
