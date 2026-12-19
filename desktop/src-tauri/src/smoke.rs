//! Built only with `--features smoke` (never in the release bundle): drives the real
//! window like a person would, asks a question on the Ask page, prints what the
//! page shows and exits 0 when matches appeared, non-zero otherwise (2 when the
//! page never reports within 60 s).

use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::AppHandle;
use tauri::webview::PageLoadEvent;

const SCRIPT: &str = r#"(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const report = (r) => window.__TAURI_INTERNALS__.invoke('smoke_report', { report: r });
  try {
    const q = 'a ghost that strikes from the shadows';
    history.pushState({}, '', '/ask?q=' + encodeURIComponent(q));
    dispatchEvent(new PopStateEvent('popstate'));
    for (let i = 0; i < 75; i++) {
      const items = [...document.querySelectorAll('ol[aria-label="Matches"] li')];
      if (items.length) {
        return report({
          ok: true,
          path: location.pathname + location.search,
          heading: document.querySelector('h1')?.textContent,
          nav: [...document.querySelectorAll('nav a')].map((a) => a.textContent.trim()),
          matches: items.map((li) => li.textContent.replace(/\s+/g, ' ').trim()),
          serviceWorker: Boolean(navigator.serviceWorker && navigator.serviceWorker.controller)
        });
      }
      await wait(200);
    }
    report({ ok: false, body: document.body.innerText.slice(0, 600) });
  } catch (e) {
    report({ ok: false, error: String(e) });
  }
})();"#;

/// Runs the script once the page has finished loading (not on a timer, which races a
/// slow load), and fails the run if the page never reports.
pub fn install<R: tauri::Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    static STARTED: AtomicBool = AtomicBool::new(false);
    builder
        .on_page_load(|webview, payload| {
            if payload.event() == PageLoadEvent::Finished && !STARTED.swap(true, Ordering::SeqCst) {
                webview.eval(SCRIPT).expect("eval smoke script");
            }
        })
        .setup(|app| {
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_secs(60));
                println!(
                    "SMOKE {{\"ok\":false,\"error\":\"no report from the page within 60 s\"}}"
                );
                handle.exit(2);
            });
            Ok(())
        })
}

#[tauri::command]
pub fn smoke_report<R: tauri::Runtime>(app: AppHandle<R>, report: Value) {
    println!("SMOKE {report}");
    app.exit(if report["ok"] == true { 0 } else { 1 });
}
