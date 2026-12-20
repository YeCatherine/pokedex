---
name: rust-development
description: Maintain Rust search parity, location drops or desktop integration.
---

# Rust development

Choose services/search-rs, services/drops-rs or desktop/src-tauri based on ownership. Trace callers before changing serialized fields. Compare search ordering with the Python reference. For drops use fixed time and seed, then exercise cell boundaries, duplicate catches and expiry.

From the selected crate run `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings` and `cargo test --locked`. Check the affected gateway or desktop command with fixtures and report contract differences.
