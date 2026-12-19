//! Spawns are deterministic and within distribution bounds; every catch rule
//! has a test that fails when the rule is removed.

use h3o::{CellIndex, LatLng};
use pokedex_drops_rs::{
    catalogue::{self, Species, weight},
    rules::{Attempt, LastCatch, RANGE_M, Reject, check},
    spawn::{RES, WINDOW_S, by_id, drops_in, log_cell, nearby, window_of},
};

const SEED: &[u8] = b"test-seed";

fn species() -> Vec<Species> {
    let json = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../search/data/creatures.json"
    ))
    .unwrap();
    catalogue::load(&json).unwrap()
}

/// 10 000 distinct resolution-9 cells spread over Europe (deterministic).
fn cells(n: usize) -> Vec<CellIndex> {
    let mut out = Vec::with_capacity(n);
    let mut i = 0u64;
    while out.len() < n {
        let lat = 40.0 + (i % 100) as f64 * 0.137;
        let lng = -5.0 + (i / 100) as f64 * 0.211;
        out.push(LatLng::new(lat, lng).unwrap().to_cell(RES));
        i += 1;
    }
    out
}

#[test]
fn same_seed_cell_and_window_give_the_same_drops() {
    let s = species();
    for (i, cell) in cells(500).into_iter().enumerate() {
        let w = 2_000_000 + i as u64;
        assert_eq!(drops_in(SEED, cell, w, &s), drops_in(SEED, cell, w, &s));
    }
    // A different seed or window gives a different world.
    let c = cells(200);
    let differs = c
        .iter()
        .filter(|cell| drops_in(SEED, **cell, 7, &s) != drops_in(b"other", **cell, 7, &s))
        .count();
    assert!(differs > 100, "{differs}");
}

#[test]
fn drop_counts_and_rarity_stay_within_bounds() {
    let s = species();
    let all = cells(10_000);
    let mut counts = [0usize; 4];
    let mut per_species = vec![0usize; s.len()];
    for (i, cell) in all.iter().enumerate() {
        let drops = drops_in(SEED, *cell, 5_000 + (i as u64 % 7), &s);
        counts[drops.len()] += 1;
        for d in &drops {
            per_species[s.iter().position(|x| x.id == d.species_id).unwrap()] += 1;
            // Every drop is inside its own cell.
            assert_eq!(LatLng::new(d.lat, d.lng).unwrap().to_cell(RES), *cell);
        }
    }
    let n = all.len() as f64;
    for (k, expected) in [0.35, 0.35, 0.2, 0.1].into_iter().enumerate() {
        let share = counts[k] as f64 / n;
        assert!((share - expected).abs() < 0.02, "{k} drops: {share}");
    }
    let total: usize = per_species.iter().sum();
    let wsum: f64 = s.iter().map(weight).sum();
    for (sp, got) in s.iter().zip(&per_species) {
        let expected = weight(sp) / wsum * total as f64;
        assert!(
            ((*got as f64) - expected).abs() < 0.25 * expected + 15.0,
            "{}: {got} vs {expected:.0}",
            sp.name
        );
    }
}

#[test]
fn a_drop_id_regenerates_the_same_drop_and_fake_ids_do_not() {
    let s = species();
    let (_, drops) = nearby(SEED, 52.52, 13.405, 1_800_000_000, &s).unwrap();
    assert!(!drops.is_empty());
    for d in &drops {
        assert_eq!(by_id(SEED, &d.id, &s).as_ref(), Some(d));
        // Under another seed the same id is a different drop (or none): ids cannot be forged across seeds.
        assert_ne!(by_id(b"other", &d.id, &s).as_ref(), Some(d));
    }
    assert_eq!(by_id(SEED, "nonsense", &s), None);
    assert_eq!(by_id(SEED, "8f1f1d48aaa0000-12-0", &s), None); // not a resolution-9 cell
    assert_eq!(
        by_id(
            SEED,
            &format!("{}-99", drops[0].id.rsplit_once('-').unwrap().0),
            &s
        ),
        None
    );
}

fn attempt<'a>(id: &'a str, lat: f64, lng: f64, now: u64) -> Attempt<'a> {
    Attempt {
        drop_id: id,
        lat,
        lng,
        now,
        already_caught: false,
        last: None,
    }
}

#[test]
fn catch_rules() {
    let s = species();
    let now = 1_800_000_000;
    let (_, drops) = nearby(SEED, 52.52, 13.405, now, &s).unwrap();
    let d = &drops[0];

    // In range, in time: caught.
    assert_eq!(
        check(SEED, &s, &attempt(&d.id, d.lat, d.lng, now)).as_ref(),
        Ok(d)
    );
    // 0.0005 deg of latitude is about 56 m: out of range.
    const _: () = assert!(RANGE_M < 56.0);
    assert_eq!(
        check(SEED, &s, &attempt(&d.id, d.lat + 0.0005, d.lng, now)),
        Err(Reject::OutOfRange)
    );
    // After the window closed, or before it opened.
    assert_eq!(
        check(SEED, &s, &attempt(&d.id, d.lat, d.lng, d.expires_at)),
        Err(Reject::Expired)
    );
    assert_eq!(
        check(
            SEED,
            &s,
            &attempt(&d.id, d.lat, d.lng, d.expires_at - WINDOW_S - 1)
        ),
        Err(Reject::Expired)
    );
    // Twice by the same device.
    let mut again = attempt(&d.id, d.lat, d.lng, now);
    again.already_caught = true;
    assert_eq!(check(SEED, &s, &again), Err(Reject::AlreadyCaught));
    // Last catch 10 km away one minute ago: 167 m/s.
    let mut fast = attempt(&d.id, d.lat, d.lng, now);
    fast.last = Some(LastCatch {
        lat: d.lat + 0.09,
        lng: d.lng,
        at: now - 60,
    });
    assert_eq!(check(SEED, &s, &fast), Err(Reject::TooFast));
    // The same distance an hour ago is fine (2.8 m/s).
    fast.last = Some(LastCatch {
        lat: d.lat + 0.09,
        lng: d.lng,
        at: now - 3600,
    });
    assert!(check(SEED, &s, &fast).is_ok());
    // An id that was never spawned.
    assert_eq!(
        check(SEED, &s, &attempt("nonsense", d.lat, d.lng, now)),
        Err(Reject::UnknownDrop)
    );
}

#[test]
fn logs_only_ever_see_a_coarse_cell() {
    let coarse = log_cell(52.520008, 13.404954).unwrap();
    assert_eq!(coarse.resolution(), h3o::Resolution::Seven);
    // About 5 km²: far coarser than the 40 m catch range.
    assert!(h3o::Resolution::Seven.area_km2() > 4.0);
    assert_eq!(window_of(WINDOW_S * 3 + 5), 3);
}
