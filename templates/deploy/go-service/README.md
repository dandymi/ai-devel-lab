# Go template (HTTP/API service)

- `ci.yml`: `go vet`, `go test -race`, image build/push.
- `Dockerfile`: static build → `distroless` nonroot (adjust `./cmd/app` and port).
- Secrets: `REGISTRY_USER`, `REGISTRY_PASSWORD`.
