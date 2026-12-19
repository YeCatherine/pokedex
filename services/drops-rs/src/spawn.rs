//! Deterministic spawns: hash(seed, cell, window) decides how many creatures
//! drop in a cell, which species, where inside the cell, and until when.

use blake2::{Blake2b512, Digest};
use h3o::{CellIndex, LatLng, Resolution};
use serde::Serialize;

use crate::catalogue::{Species, weight};

/// Spawn cells: resolution 9, about 0.1 km² each.
pub const RES: Resolution = Resolution::Nine;
/// Coarse cell for logs and traces (resolution 7, about 5 km²): never finer.
pub const LOG_RES: Resolution = Resolution::Seven;
/// Drops live for one window.
pub const WINDOW_S: u64 = 15 * 60;
/// Chance of 0, 1, 2 or 3 drops in a cell in a window.
const COUNT_WEIGHTS: [f64; 4] = [0.35, 0.35, 0.2, 0.1];

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Drop {
    /// "<cell hex>-<window>-<n>": enough to regenerate the drop, so nothing is stored.
    pub id: String,
    pub species_id: u32,
    pub species: String,
    pub lat: f64,
    pub lng: f64,
    /// Unix seconds when the drop disappears.
    pub expires_at: u64,
}

pub fn window_of(unix_s: u64) -> u64 {
    unix_s / WINDOW_S
}

/// A stream of uniform numbers in [0, 1) from one hash.
struct Draws {
    bytes: Vec<u8>,
    at: usize,
}

impl Draws {
    fn new(seed: &[u8], cell: CellIndex, window: u64) -> Self {
        let mut h = Blake2b512::new();
        h.update(seed);
        h.update(u64::from(cell).to_le_bytes());
        h.update(window.to_le_bytes());
        Draws {
            bytes: h.finalize().to_vec(),
            at: 0,
        }
    }

    fn next(&mut self) -> f64 {
        if self.at + 4 > self.bytes.len() {
            let mut h = Blake2b512::new();
            h.update(&self.bytes);
            self.bytes = h.finalize().to_vec();
            self.at = 0;
        }
        let v = u32::from_le_bytes(self.bytes[self.at..self.at + 4].try_into().unwrap());
        self.at += 4;
        f64::from(v) / (f64::from(u32::MAX) + 1.0)
    }
}

fn pick<T>(items: &[T], weights: impl Fn(&T) -> f64, u: f64) -> usize {
    let total: f64 = items.iter().map(&weights).sum();
    let mut acc = 0.0;
    for (i, item) in items.iter().enumerate() {
        acc += weights(item) / total;
        if u < acc {
            return i;
        }
    }
    items.len() - 1
}

/// The drops in one cell during one window.
pub fn drops_in(seed: &[u8], cell: CellIndex, window: u64, species: &[Species]) -> Vec<Drop> {
    if species.is_empty() {
        return vec![];
    }
    let mut d = Draws::new(seed, cell, window);
    let count = pick(&COUNT_WEIGHTS, |w| *w, d.next());
    let centre = LatLng::from(cell);
    let radius_m = RES.edge_length_m() * 0.8;
    let mut out = Vec::with_capacity(count);
    for n in 0..count {
        let s = &species[pick(species, weight, d.next())];
        // A point inside the cell: tries offsets from the centre until one stays in it.
        let (mut lat, mut lng) = (centre.lat(), centre.lng());
        for _ in 0..8 {
            let r = radius_m * d.next().sqrt();
            let theta = d.next() * std::f64::consts::TAU;
            let dlat = (r * theta.cos()) / 111_320.0;
            let dlng = (r * theta.sin()) / (111_320.0 * centre.lat().to_radians().cos());
            if let Ok(p) = LatLng::new(centre.lat() + dlat, centre.lng() + dlng)
                && p.to_cell(RES) == cell
            {
                (lat, lng) = (p.lat(), p.lng());
                break;
            }
        }
        out.push(Drop {
            id: format!("{cell}-{window}-{n}"),
            species_id: s.id,
            species: s.name.clone(),
            lat,
            lng,
            expires_at: (window + 1) * WINDOW_S,
        });
    }
    out
}

/// Drops in the cell at (lat, lng) and its ring of neighbours.
pub fn nearby(
    seed: &[u8],
    lat: f64,
    lng: f64,
    unix_s: u64,
    species: &[Species],
) -> Option<(CellIndex, Vec<Drop>)> {
    let here = LatLng::new(lat, lng).ok()?.to_cell(RES);
    let window = window_of(unix_s);
    let mut cells: Vec<CellIndex> = here.grid_disk::<Vec<_>>(1);
    cells.sort();
    Some((
        here,
        cells
            .into_iter()
            .flat_map(|c| drops_in(seed, c, window, species))
            .collect(),
    ))
}

/// Regenerates a drop from its id, for the catch check (None if the id is not real).
pub fn by_id(seed: &[u8], id: &str, species: &[Species]) -> Option<Drop> {
    let mut parts = id.rsplitn(3, '-');
    let n: usize = parts.next()?.parse().ok()?;
    let window: u64 = parts.next()?.parse().ok()?;
    let cell: CellIndex = parts.next()?.parse().ok()?;
    if cell.resolution() != RES {
        return None;
    }
    drops_in(seed, cell, window, species).into_iter().nth(n)
}

/// The coarse cell that may appear in logs and traces.
pub fn log_cell(lat: f64, lng: f64) -> Option<CellIndex> {
    Some(LatLng::new(lat, lng).ok()?.to_cell(LOG_RES))
}
