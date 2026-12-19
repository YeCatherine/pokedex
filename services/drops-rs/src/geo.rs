//! Distances, bearings and the words people read instead of a map.

const EARTH_M: f64 = 6_371_008.8;

/// Great-circle distance in metres.
pub fn distance_m(a: (f64, f64), b: (f64, f64)) -> f64 {
    let (la1, lo1, la2, lo2) = (
        a.0.to_radians(),
        a.1.to_radians(),
        b.0.to_radians(),
        b.1.to_radians(),
    );
    let h = ((la2 - la1) / 2.0).sin().powi(2)
        + la1.cos() * la2.cos() * ((lo2 - lo1) / 2.0).sin().powi(2);
    2.0 * EARTH_M * h.sqrt().asin()
}

/// Initial bearing from a to b, degrees clockwise from north (0..360).
pub fn bearing_deg(a: (f64, f64), b: (f64, f64)) -> f64 {
    let (la1, la2) = (a.0.to_radians(), b.0.to_radians());
    let dl = (b.1 - a.1).to_radians();
    let y = dl.sin() * la2.cos();
    let x = la1.cos() * la2.sin() - la1.sin() * la2.cos() * dl.cos();
    (y.atan2(x).to_degrees() + 360.0) % 360.0
}

/// "north-east" etc.: eight directions, for a list that works without a map.
pub fn compass(bearing: f64) -> &'static str {
    const WORDS: [&str; 8] = [
        "north",
        "north-east",
        "east",
        "south-east",
        "south",
        "south-west",
        "west",
        "north-west",
    ];
    WORDS[(((bearing + 22.5) % 360.0) / 45.0) as usize % 8]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn distance_and_direction_match_known_points() {
        // 0.001 degrees of latitude is about 111 m.
        let d = distance_m((52.0, 13.0), (52.001, 13.0));
        assert!((d - 111.2).abs() < 0.5, "{d}");
        assert_eq!(compass(bearing_deg((52.0, 13.0), (52.001, 13.0))), "north");
        assert_eq!(compass(bearing_deg((52.0, 13.0), (52.0, 13.001))), "east");
        assert_eq!(
            compass(bearing_deg((52.0, 13.0), (51.999, 12.999))),
            "south-west"
        );
    }
}
