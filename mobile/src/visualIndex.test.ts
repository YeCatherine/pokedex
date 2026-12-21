import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test, vi } from "vitest";
import { joinIndex, loadVisualIndex } from "./visualIndex";

describe("joinIndex", () => {
  const index = [
    { id: 25, name: "pikachu", types: ["electric"], color: "yellow" },
    { id: 4, name: "charmander", types: ["fire"] },
  ];

  test("adds the index fields of the species with the same name", () => {
    const [pika] = joinIndex([{ id: 25, name: "pikachu" }], index);
    expect(pika).toMatchObject({
      id: 25,
      name: "pikachu",
      types: ["electric"],
      color: "yellow",
    });
  });

  test("never lends another creature's fields: unmatched names stay bare", () => {
    const [fern] = joinIndex([{ id: 1, name: "fernlynx" }], index);
    expect(fern).toEqual({ id: 1, name: "fernlynx" });
  });

  test("keeps the catalogue's id and order", () => {
    const joined = joinIndex(
      [
        { id: 9, name: "charmander" },
        { id: 25, name: "pikachu" },
      ],
      index,
    );
    expect(joined.map((e) => [e.id, e.name])).toEqual([
      [9, "charmander"],
      [25, "pikachu"],
    ]);
  });
});

describe("loadVisualIndex", () => {
  test("reads the configured url when one is set", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            entries: [{ id: 1, name: "fernlynx", types: ["forest"] }],
          }),
        ),
    );
    const entries = await loadVisualIndex(
      fetchImpl as unknown as typeof fetch,
      "http://127.0.0.1:5231/fixtures/visual-index.json",
    );
    expect(fetchImpl).toHaveBeenCalledWith(
      "http://127.0.0.1:5231/fixtures/visual-index.json",
    );
    expect(entries[0].types).toEqual(["forest"]);
  });

  test("fails on an http error instead of returning nothing", async () => {
    const fetchImpl = vi.fn(async () => new Response("", { status: 404 }));
    await expect(
      loadVisualIndex(
        fetchImpl as unknown as typeof fetch,
        "http://x/index.json",
      ),
    ).rejects.toThrow("404");
  });

  test("the bundled copy matches the web's visual-index.json", () => {
    const web = readFileSync(
      resolve(__dirname, "../../packages/pokedex/public/visual-index.json"),
      "utf8",
    );
    const bundled = readFileSync(
      resolve(__dirname, "../assets/visual-index.json"),
      "utf8",
    );
    expect(JSON.parse(bundled)).toEqual(JSON.parse(web));
    expect(JSON.parse(bundled).entries).toHaveLength(1025);
  });
});
