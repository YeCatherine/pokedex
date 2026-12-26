"""The real-catalogue corpus pnpm dev serves: built from PokeAPI, chosen with SEARCH_CORPUS."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from pokedex_search import corpus
from pokedex_search.app import create_app
from pokedex_search.live_corpus import OUT, creature_from, evolution_items, level_up_moves, link_evolutions
from pokedex_search.search import Searcher


def _ref(name: str, kind: str, i: int) -> dict:
    return {"name": name, "url": f"https://pokeapi.co/api/v2/{kind}/{i}/"}


def _learned(group: int, level: int, method: str = "level-up") -> dict:
    return {
        "level_learned_at": level,
        "move_learn_method": {"name": method},
        "version_group": _ref(f"g{group}", "version-group", group),
    }


POKEMON = {
    "id": 25,
    "height": 4,
    "weight": 60,
    "types": [{"slot": 1, "type": {"name": "electric"}}],
    "abilities": [
        {"slot": 3, "ability": {"name": "lightning-rod"}},
        {"slot": 1, "ability": {"name": "static"}},
    ],
    "stats": [{"base_stat": 35, "stat": {"name": "hp"}}, {"base_stat": 90, "stat": {"name": "speed"}}],
    "moves": [
        {"move": {"name": "thunder-shock"}, "version_group_details": [_learned(1, 1), _learned(25, 1)]},
        {"move": {"name": "thunderbolt"}, "version_group_details": [_learned(25, 36)]},
        {"move": {"name": "old-only"}, "version_group_details": [_learned(1, 50)]},
        {"move": {"name": "tm-move"}, "version_group_details": [_learned(25, 0, "machine")]},
    ],
}
SPECIES = {
    "name": "pikachu",
    "names": [
        {"language": {"name": "ja"}, "name": "ピカチュウ"},
        {"language": {"name": "en"}, "name": "Pikachu"},
    ],
    "evolves_from_species": {"name": "pichu"},
    "genera": [
        {"language": {"name": "ja"}, "genus": "ねずみポケモン"},
        {"language": {"name": "en"}, "genus": "Mouse Pokémon"},
    ],
    "color": {"name": "yellow"},
    "shape": {"name": "quadruped"},
    "habitat": {"name": "forest"},
}
MOVES = {
    "thunderbolt": {
        "power": 90,
        "type": {"name": "electric"},
        "damage_class": {"name": "special"},
        "effect_chance": 10,
        "effect_entries": [
            {"language": {"name": "en"}, "short_effect": "Has a $effect_chance% chance to paralyze."}
        ],
    }
}


def test_level_up_moves_come_from_the_newest_version_group_in_level_order():
    assert level_up_moves(POKEMON) == ["thunder-shock", "thunderbolt"]
    assert level_up_moves(POKEMON, keep=1) == ["thunderbolt"]
    assert level_up_moves({"moves": []}) == []


def test_a_corpus_entry_has_the_fixture_shape_with_english_names_and_move_effects():
    c = creature_from(SPECIES, POKEMON, MOVES)
    assert c["displayName"] == "Pikachu" and c["abilities"] == ["static", "lightning-rod"]
    assert c["stats"] == {"hp": 35, "speed": 90} and c["evolvesFrom"] == "pichu"
    assert c["moves"][1] == {
        "name": "thunderbolt",
        "power": 90,
        "type": "electric",
        "damageClass": "special",
        "effect": "Has a 10% chance to paralyze.",
    }
    # A move PokeAPI did not return still names the creature's move.
    assert c["moves"][0]["name"] == "thunder-shock" and c["moves"][0]["power"] == 0
    fixture_keys = set(corpus.json.loads(corpus.DATA.read_text())[0])
    assert set(c) == fixture_keys | {"genus", "color", "shape", "habitat"}
    # What a species looks like and is called, so "mouse" or "yellow" can find it.
    assert (c["genus"], c["color"], c["shape"], c["habitat"]) == ("Mouse", "yellow", "quadruped", "forest")


def test_evolves_to_is_the_inverse_of_evolves_from():
    a = {"id": 1, "name": "a", "evolvesFrom": None, "evolvesTo": []}
    b = {"id": 2, "name": "b", "evolvesFrom": "a", "evolvesTo": []}
    c = {"id": 3, "name": "c", "evolvesFrom": "a", "evolvesTo": []}
    link_evolutions([c, a, b])
    assert a["evolvesTo"] == ["b", "c"] and b["evolvesTo"] == []


def test_search_corpus_env_selects_the_catalogue(monkeypatch):
    monkeypatch.delenv("SEARCH_CORPUS", raising=False)
    assert len(corpus.load()) == 30
    monkeypatch.setenv("SEARCH_CORPUS", str(OUT))
    assert len(corpus.load()) == 1025


@pytest.fixture(scope="module")
def real():
    return Searcher(corpus.load(Path(OUT)))


def test_the_committed_real_corpus_answers_about_real_species(real):
    names = lambda q: [h.name for h in real.search(q).hits]  # noqa: E731
    assert names("pikachu")[0] == "pikachu"
    assert names("what does pikachu evolve into")[0] == "raichu"
    assert "pikachu" in names("electric creatures") or "pikachu" in [
        c.name for c in real.catalogue if "electric" in c.types
    ]
    # Species words ("mouse") and looks reach the real catalogue, not only types.
    assert "pikachu" in names("lightning mouse-like creature")[:5]
    assert "pikachu" in names("electric mouse")[:5]
    assert "charmander" in names("fire lizard")[:5]
    fastest = real.search("fastest water creature").hits[0]
    water = [c for c in real.catalogue if "water" in c.types]
    assert fastest.name == max(water, key=lambda c: c.stats["speed"]).name


def test_the_app_serves_the_catalogue_search_corpus_names(monkeypatch):
    monkeypatch.setenv("SEARCH_CORPUS", str(OUT))
    c = TestClient(create_app())
    assert c.get("/health").json()["documents"] == 1025
    hits = c.post("/search", json={"q": "fastest water creature", "k": 3}).json()["hits"]
    water = {c.name for c in corpus.load(OUT) if "water" in c.types}
    assert hits and {h["name"] for h in hits} <= water


def test_everyday_type_words_resolve_to_the_catalogues_own_types(real, catalogue):
    from pokedex_search.query import parse

    # The real catalogue has PokeAPI's types: "fire" is fire, not the fixtures' ember.
    assert parse("strong fire creatures", real.catalogue).types == ["fire"]
    assert parse("plant creatures", real.catalogue).types == ["grass"]
    assert parse("creatures of the shadows", real.catalogue).types == ["ghost"]
    assert parse("electric mouse", real.catalogue).types == ["electric"]
    hits = real.search("strong fire creatures").hits
    fire = {c.name for c in real.catalogue if "fire" in c.types}
    assert hits and {h.name for h in hits} <= fire
    # The fixture catalogue keeps its own words.
    assert parse("strong fire creatures", catalogue).types == ["ember"]
    assert parse("creatures of the shadows", catalogue).types == ["shade"]


def test_evolution_items_come_from_use_item_triggers_in_the_chain(real):
    chain = {
        "chain": {
            "species": {"name": "pichu"},
            "evolves_to": [
                {
                    "species": {"name": "pikachu"},
                    "evolution_details": [{"trigger": {"name": "level-up"}, "item": None}],
                    "evolves_to": [
                        {
                            "species": {"name": "raichu"},
                            "evolution_details": [
                                {"trigger": {"name": "use-item"}, "item": {"name": "thunder-stone"}}
                            ],
                            "evolves_to": [],
                        }
                    ],
                }
            ],
        }
    }
    assert evolution_items(chain) == {"raichu": "thunder-stone"}
    assert evolution_items(None) == {}
    # The committed corpus carries them, so "evolve with an item" works on real data.
    assert "raichu" in [h.name for h in real.search("electric creatures that evolve with an item").hits]


def test_enrich_fills_looks_from_the_visual_index_without_the_network(tmp_path):
    from pokedex_search.live_corpus import enrich

    entries = [{"id": 25, "name": "pikachu"}, {"id": 1, "name": "bulbasaur", "genus": "Seed"}]
    index = {
        "entries": [
            {
                "name": "pikachu",
                "genus": "Mouse",
                "color": "yellow",
                "shape": "quadruped",
                "habitat": "forest",
            }
        ]
    }
    out = enrich(entries, index)
    assert out[0]["genus"] == "Mouse" and out[0]["habitat"] == "forest"
    assert out[1] == {
        "id": 1,
        "name": "bulbasaur",
        "genus": "Seed",
        "color": None,
        "shape": None,
        "habitat": None,
    }
