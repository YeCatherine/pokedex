//! Catches only: (drop id, hashed device, time, the drop's position). Spawns
//! need no storage, and the player's own coordinates are never written.

use blake2::{Blake2b512, Digest};
use rusqlite::{Connection, OptionalExtension, params};

use crate::rules::LastCatch;

pub struct Store {
    db: Connection,
}

/// Device tokens are random strings kept on the device; only a hash is stored.
pub fn device_hash(token: &str) -> String {
    let digest = Blake2b512::digest(token.as_bytes());
    digest[..16].iter().map(|b| format!("{b:02x}")).collect()
}

impl Store {
    pub fn open(path: &str) -> rusqlite::Result<Self> {
        let db = Connection::open(path)?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS catches (
               drop_id TEXT NOT NULL,
               device TEXT NOT NULL,
               at INTEGER NOT NULL,
               drop_lat REAL NOT NULL,
               drop_lng REAL NOT NULL,
               species TEXT NOT NULL,
               PRIMARY KEY (drop_id, device)
             );
             CREATE INDEX IF NOT EXISTS catches_by_device ON catches (device, at DESC);",
        )?;
        Ok(Store { db })
    }

    pub fn caught(&self, drop_id: &str, device: &str) -> rusqlite::Result<bool> {
        self.db
            .query_row(
                "SELECT 1 FROM catches WHERE drop_id = ?1 AND device = ?2",
                params![drop_id, device],
                |_| Ok(()),
            )
            .optional()
            .map(|r| r.is_some())
    }

    pub fn last(&self, device: &str) -> rusqlite::Result<Option<LastCatch>> {
        self.db
            .query_row(
                "SELECT drop_lat, drop_lng, at FROM catches WHERE device = ?1 ORDER BY at DESC LIMIT 1",
                params![device],
                |r| Ok(LastCatch { lat: r.get(0)?, lng: r.get(1)?, at: r.get::<_, i64>(2)? as u64 }),
            )
            .optional()
    }

    /// Records a catch; false when the same device already has it (the primary key decides).
    pub fn record(
        &self,
        drop_id: &str,
        device: &str,
        at: u64,
        lat: f64,
        lng: f64,
        species: &str,
    ) -> rusqlite::Result<bool> {
        let n = self.db.execute(
            "INSERT OR IGNORE INTO catches (drop_id, device, at, drop_lat, drop_lng, species) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![drop_id, device, at as i64, lat, lng, species],
        )?;
        Ok(n == 1)
    }
}
