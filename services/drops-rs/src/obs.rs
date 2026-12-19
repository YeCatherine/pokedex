//! What the service writes to its log and trace: never coordinates, only the
//! resolution-7 cell (about 5 km²), the route, the outcome and the trace id.

use serde_json::json;

use crate::spawn::log_cell;

pub fn log_line(route: &str, lat: f64, lng: f64, outcome: &str, trace_id: &str) -> String {
    let area = log_cell(lat, lng)
        .map(|c| c.to_string())
        .unwrap_or_else(|| "invalid".into());
    json!({"route": route, "area_res7": area, "outcome": outcome, "trace_id": trace_id}).to_string()
}

#[cfg(test)]
mod tests {
    use super::log_line;

    #[test]
    fn log_lines_carry_no_coordinates() {
        let line = log_line("catch", 52.520008, 13.404954, "too-fast", "abc");
        assert!(!line.contains("52.52") && !line.contains("13.40"), "{line}");
        assert!(line.contains("\"area_res7\""));
    }
}
