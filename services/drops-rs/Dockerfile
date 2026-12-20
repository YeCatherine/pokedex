# syntax=docker/dockerfile:1.7
# Pokédex drops service (Rust, axum). Build context: services/drops-rs, plus the
# shared creature catalogue as a named context:
#   docker build -t pokedex-drops --build-context catalogue=services/search/data services/drops-rs
# (deploy/compose.yaml passes it as additional_contexts.)

ARG RUST_IMAGE=rust:1.99.1-slim-bookworm
ARG RUNTIME_IMAGE=debian:12-slim

FROM ${RUST_IMAGE} AS build
WORKDIR /src
# Dependencies first, against stub sources, so this layer survives code edits.
COPY Cargo.toml Cargo.lock ./
RUN mkdir src \
 && echo 'fn main() {}' > src/main.rs \
 && touch src/lib.rs \
 && cargo fetch --locked
COPY src ./src
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    touch src/main.rs src/lib.rs \
 && cargo build --release --locked --bin pokedex-drops-rs \
 && cp target/release/pokedex-drops-rs /usr/local/bin/pokedex-drops-rs

FROM ${RUNTIME_IMAGE} AS runtime
RUN groupadd --system --gid 10001 app \
 && useradd --system --uid 10001 --gid app --no-create-home --shell /usr/sbin/nologin app \
 && mkdir -p /data \
 && chown app:app /data
COPY --from=build /usr/local/bin/pokedex-drops-rs /usr/local/bin/pokedex-drops-rs
COPY --from=catalogue creatures.json /app/creatures.json
ENV PORT=5350 \
    CATALOGUE_PATH=/app/creatures.json \
    DROPS_DB=/data/drops.sqlite
VOLUME ["/data"]
USER app
EXPOSE 5350
# The runtime image has no curl; bash's /dev/tcp sends one GET and checks the status line.
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/5350 && printf 'GET /health HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n' >&3 && head -n1 <&3 | grep -q ' 200 '"]
# Graceful shutdown listens for Ctrl-C (SIGINT), so stop it with SIGINT.
STOPSIGNAL SIGINT
CMD ["pokedex-drops-rs"]
