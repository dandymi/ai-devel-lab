# Template Ruby on Rails

- `ci.yml`: Ruby 3.3 (bundler-cache), schema test, RSpec.
- `Dockerfile`: `ruby:3.3-slim` + esbuild/asset build da adeguare se usi Sprockets/Propshaft.
- Segreti: `REGISTRY_USER`, `REGISTRY_PASSWORD`.
