# Ente's web image with the photos page of this fork. The other pages stay as they are.
FROM node:24 AS builder
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --target wasm32-unknown-unknown
ENV PATH="/root/.cargo/bin:${PATH}" NEXT_PUBLIC_ENTE_ENDPOINT=ENTE_API_ORIGIN_PLACEHOLDER
WORKDIR /build/web
COPY rust ../rust
COPY web .
RUN --mount=type=cache,target=/root/.npm npm ci
RUN --mount=type=cache,target=/root/.cargo/registry --mount=type=cache,target=/build/rust/target npm run build:photos

FROM builder AS test
RUN npm run test --workspace photos

FROM ghcr.io/ente/web
RUN rm -r /out/photos
COPY --from=builder /build/web/apps/photos/out /out/photos
