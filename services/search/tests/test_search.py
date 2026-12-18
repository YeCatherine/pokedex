from pokedex_search.bm25 import BM25
from pokedex_search.query import HIGH, parse


def names(result):
    return [h.name for h in result.hits]


def test_bm25_prefers_rare_matching_terms():
    bm25 = BM25([["leaf", "forest"], ["forest", "forest", "earth"], ["water"]])
    scores = bm25.scores(["leaf"])
    assert scores[0] > 0 and scores[1] == 0 and scores[2] == 0


def test_parser_turns_everyday_words_into_a_typed_filter(catalogue):
    p = parse("fast fire creatures", catalogue)
    assert p.types == ["ember"] and p.min_stats == {"speed": HIGH} and p.text == ""
    assert parse("the heaviest one", catalogue).sort_by == "weight"
    assert parse("creatures that know prism-shard", catalogue).move == "prism-shard"
    assert parse("creatures that evolve with an item", catalogue).evolves_with_item


def test_parser_forgives_spelling_in_creature_names(catalogue):
    assert parse("what does fernlnyx evolve into", catalogue).evolves_from == "fernlynx"
    assert parse("what evolves into thornlinx", catalogue).evolves_into == "thornlynx"
    assert parse("cloudsael", catalogue).names == ["cloudseal"]


def test_search_answers_names_types_and_evolution(searcher):
    assert names(searcher.search("Glimmerfin"))[0] == "glimmerfin"
    assert names(searcher.search("glimerfin"))[0] == "glimmerfin"
    assert set(names(searcher.search("electric creatures"))) == {"sparkit", "stormgull", "voltbug"}
    assert names(searcher.search("what does ripplet evolve into")) == ["tidewhisk", "reefray"]


def test_search_says_why_and_times_each_stage(searcher):
    result = searcher.search("fast water creatures")
    assert result.parsed.structured()
    assert all("matches the filter" in h.why for h in result.hits)
    assert {"parse", "filter", "fuse"} <= set(result.timings_ms)


def test_nothing_relevant_returns_nothing_rather_than_noise(searcher):
    assert names(searcher.search("qqqq zzzz")) == []
