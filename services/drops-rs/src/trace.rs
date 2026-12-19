//! W3C trace context: continue the caller's trace, or start one.
//! No span exporter in this port: the id is returned so a caller can join it to its own trace.

use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};

fn random_u64() -> u64 {
    let mut h = RandomState::new().build_hasher();
    h.write_u128(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos(),
    );
    h.finish()
}

fn is_hex(s: &str, len: usize) -> bool {
    s.len() == len
        && s.bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

/// The trace id from a valid `traceparent` (version 00, non-zero ids), else a new random one.
pub fn trace_id(traceparent: Option<&str>) -> String {
    if let Some(tp) = traceparent {
        let parts: Vec<&str> = tp.trim().split('-').collect();
        if parts.len() == 4
            && parts[0] == "00"
            && is_hex(parts[1], 32)
            && is_hex(parts[2], 16)
            && is_hex(parts[3], 2)
            && parts[1].bytes().any(|b| b != b'0')
            && parts[2].bytes().any(|b| b != b'0')
        {
            return parts[1].to_string();
        }
    }
    format!("{:016x}{:016x}", random_u64(), random_u64())
}

#[cfg(test)]
mod tests {
    use super::trace_id;

    #[test]
    fn continues_a_valid_trace_and_replaces_an_invalid_one() {
        let id = "0af7651916cd43dd8448eb211c80319c";
        assert_eq!(trace_id(Some(&format!("00-{id}-b7ad6b7169203331-01"))), id);
        for bad in [
            "00-00000000000000000000000000000000-b7ad6b7169203331-01",
            "garbage",
            "00-ZZ-1-01",
        ] {
            let new = trace_id(Some(bad));
            assert_eq!(new.len(), 32);
            assert_ne!(new, "00000000000000000000000000000000");
        }
        assert_ne!(trace_id(None), trace_id(None));
    }
}
