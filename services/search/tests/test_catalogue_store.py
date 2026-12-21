"""The catalogue store under FastAPI's thread pool: reads, uploads and evictions at the same time."""

from __future__ import annotations

import threading
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor

from pokedex_search.catalogues.store import CatalogueStore
from pokedex_search.embed import HashingEmbedder


class _PausingDict(OrderedDict):
    """Pauses the first get() until another thread has had the chance to change the dict."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.paused = threading.Event()
        self.resume = threading.Event()

    def get(self, key, default=None):
        found = super().get(key, default)
        if not self.paused.is_set():
            self.paused.set()
            # Without a lock the other thread evicts `key` here; with one it waits, so this times out.
            self.resume.wait(0.3)
        return found


def test_a_read_racing_an_eviction_does_not_fail():
    store = CatalogueStore(capacity=1)
    a = store.add("a", "name\nx\n")
    store._held = _PausingDict(store._held)
    errors: list[BaseException] = []

    def read():
        try:
            store.get(a.id)
        except BaseException as e:  # noqa: BLE001 - the test reports whatever escapes
            errors.append(e)

    reader = threading.Thread(target=read)
    reader.start()
    assert store._held.paused.wait(2)
    writer = threading.Thread(target=lambda: store.add("b", "name\ny\n"))
    writer.start()
    writer.join(0.1)
    store._held.resume.set()
    reader.join(2)
    writer.join(2)
    assert errors == []
    assert list(store._held) != [a.id]


def test_two_uploads_of_one_file_at_once_keep_one_catalogue():
    both_building = threading.Barrier(2, timeout=2)

    def embedder():
        both_building.wait()
        return HashingEmbedder()

    store = CatalogueStore(embedder=embedder)
    with ThreadPoolExecutor(2) as pool:
        first, second = pool.map(lambda _: store.add("gear", "name\nx\ny\n"), range(2))
    assert first is second
    assert store.get(first.id) is first
    assert len(store._held) == 1


def test_many_threads_reading_and_uploading_never_fail():
    store = CatalogueStore(capacity=2)
    ids = [store.add(f"f{i}", f"name\nitem{i}\n").id for i in range(4)]

    def work(i: int):
        if i % 3 == 0:
            store.add(f"f{i % 4}", f"name\nitem{i % 4}\n")
        else:
            store.get(ids[i % 4])

    with ThreadPoolExecutor(8) as pool:
        list(pool.map(work, range(400)))
    assert len(store._held) <= 2


# --- one namespace per client -----------------------------------------------------------------


def test_a_client_cannot_read_another_clients_catalogue():
    store = CatalogueStore()
    mine = store.add("gear", "name\nx\n", owner="alice")
    assert store.get(mine.id, owner="alice") is mine
    assert store.get(mine.id, owner="bob") is None
    assert store.get(mine.id) is None


def test_the_same_file_from_two_clients_is_two_catalogues():
    store = CatalogueStore()
    a = store.add("gear", "name\nx\n", owner="alice")
    b = store.add("gear", "name\nx\n", owner="bob")
    assert a.id != b.id and a is not b


def test_a_client_over_its_share_evicts_only_its_own_catalogues():
    store = CatalogueStore(capacity=8, per_client=2)
    bobs = store.add("bob", "name\nb\n", owner="bob")
    for i in range(8):
        store.add(f"f{i}", f"name\nitem{i}\n", owner="alice")
    assert store.get(bobs.id, owner="bob") is bobs
    assert sum(1 for c in store._held.values() if c.owner == "alice") == 2


def test_a_full_store_evicts_from_the_client_holding_the_most():
    store = CatalogueStore(capacity=4, per_client=3)
    bobs = store.add("bob", "name\nb\n", owner="bob")
    for i in range(3):
        store.add(f"a{i}", f"name\na{i}\n", owner="alice")
    # Full (4). Carol's upload evicts alice's oldest, not bob's single catalogue, though bob's is older.
    store.add("carol", "name\nc\n", owner="carol")
    assert store.get(bobs.id, owner="bob") is bobs
    assert sum(1 for c in store._held.values() if c.owner == "alice") == 2
