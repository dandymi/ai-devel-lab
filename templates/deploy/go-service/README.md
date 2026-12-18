# Template Go (servizio HTTP/API)

- `ci.yml`: `go vet`, `go test -race`, build/push immagine.
- `Dockerfile`: build statico → `distroless` nonroot (adegua `./cmd/app` e porta).
- Segreti: `REGISTRY_USER`, `REGISTRY_PASSWORD`.
