//! Catch rules, checked on the server: the drop is real and still there, the
//! player is close enough, did not move impossibly fast since their last
//! catch, and has not caught this drop before.

use serde::Serialize;

use crate::catalogue::Species;
use crate::geo::distance_m;
use crate::spawn::{Drop, by_id};

/// How close the player must be, in metres.
pub const RANGE_M: f64 = 40.0;
/// Fastest believable travel between catches (about 180 km/h).
pub const MAX_SPEED_M_S: f64 = 50.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Reject {
    UnknownDrop,
    Expired,
    OutOfRange,
    TooFast,
    AlreadyCaught,
}

impl Reject {
    pub fn as_str(self) -> &'static str {
        match self {
            Reject::UnknownDrop => "unknown-drop",
            Reject::Expired => "expired",
            Reject::OutOfRange => "out-of-range",
            Reject::TooFast => "too-fast",
            Reject::AlreadyCaught => "already-caught",
        }
    }
}

/// The device's previous catch: the drop's position (not the player's) and time.
#[derive(Debug, Clone, Copy)]
pub struct LastCatch {
    pub lat: f64,
    pub lng: f64,
    pub at: u64,
}

pub struct Attempt<'a> {
    pub drop_id: &'a str,
    pub lat: f64,
    pub lng: f64,
    pub now: u64,
    pub already_caught: bool,
    pub last: Option<LastCatch>,
}

pub fn check(seed: &[u8], species: &[Species], a: &Attempt) -> Result<Drop, Reject> {
    let drop = by_id(seed, a.drop_id, species).ok_or(Reject::UnknownDrop)?;
    let window_start = drop.expires_at - crate::spawn::WINDOW_S;
    if a.now >= drop.expires_at || a.now < window_start {
        return Err(Reject::Expired);
    }
    if distance_m((a.lat, a.lng), (drop.lat, drop.lng)) > RANGE_M {
        return Err(Reject::OutOfRange);
    }
    if a.already_caught {
        return Err(Reject::AlreadyCaught);
    }
    if let Some(last) = a.last {
        let metres = distance_m((last.lat, last.lng), (drop.lat, drop.lng));
        let seconds = a.now.saturating_sub(last.at).max(1) as f64;
        if metres / seconds > MAX_SPEED_M_S {
            return Err(Reject::TooFast);
        }
    }
    Ok(drop)
}
