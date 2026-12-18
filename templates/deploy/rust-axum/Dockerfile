FROM rust:1-slim-bookworm AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --release

FROM debian:bookworm-slim
RUN useradd -r -u 10001 app
COPY --from=build /src/target/release/app /usr/local/bin/app
USER app
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/app"]
