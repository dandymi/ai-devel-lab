# Kotlin template (Gradle, JVM)

- `ci.yml`: JDK 21, Gradle `test build --no-daemon`, image build/push.
- `Dockerfile`: JRE 21 alpine + fat jar from `build/libs/`.
- Secrets: `REGISTRY_USER`, `REGISTRY_PASSWORD`.
