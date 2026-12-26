# The photos page of this fork: inside Ente's web image (default), or for the Mac app (target "mac").
FROM node:24 AS builder
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --target wasm32-unknown-unknown
ENV PATH="/root/.cargo/bin:${PATH}"
WORKDIR /build/web
COPY rust ../rust
COPY desktop/package.json ../desktop/
COPY web .
RUN --mount=type=cache,target=/root/.npm npm ci

FROM builder AS web
RUN --mount=type=cache,target=/root/.cargo/registry --mount=type=cache,target=/build/rust/target \
    NEXT_PUBLIC_ENTE_ENDPOINT=ENTE_API_ORIGIN_PLACEHOLDER npm run build:photos

FROM web AS test
RUN npm run test --workspace photos

FROM builder AS desktop
RUN --mount=type=cache,target=/root/.cargo/registry --mount=type=cache,target=/build/rust/target \
    _ENTE_IS_DESKTOP=1 npm run build:photos

FROM scratch AS mac
COPY --from=desktop /build/web/apps/photos/out /

# The other pages stay as they are.
FROM ghcr.io/ente/web
RUN rm -r /out/photos
COPY --from=web /build/web/apps/photos/out /out/photos
