# Template Kotlin (Gradle, JVM)

- `ci.yml`: JDK 21, Gradle `test build --no-daemon`, build/push immagine.
- `Dockerfile`: JRE 21 alpine + fat jar da `build/libs/`.
- Segreti: `REGISTRY_USER`, `REGISTRY_PASSWORD`.
