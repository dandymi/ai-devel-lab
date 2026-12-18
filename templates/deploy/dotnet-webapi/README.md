# Template .NET (ASP.NET Core)

- `ci.yml`: .NET 8, restore/build/test/publish, build/push immagine.
- `Dockerfile`: SDK → runtime aspnet (adegua `App.dll`).
- Segreti: `REGISTRY_USER`, `REGISTRY_PASSWORD`.
