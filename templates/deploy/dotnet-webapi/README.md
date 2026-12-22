# .NET template (ASP.NET Core)

- `ci.yml`: .NET 8, restore/build/test/publish, image build/push.
- `Dockerfile`: SDK → aspnet runtime (adjust `App.dll`).
- Secrets: `REGISTRY_USER`, `REGISTRY_PASSWORD`.
