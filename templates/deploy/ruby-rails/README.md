# Ruby on Rails template

- `ci.yml`: Ruby 3.3 (bundler-cache), schema test, RSpec.
- `Dockerfile`: `ruby:3.3-slim` + esbuild/asset build to adjust if you use Sprockets/Propshaft.
- Secrets: `REGISTRY_USER`, `REGISTRY_PASSWORD`.
