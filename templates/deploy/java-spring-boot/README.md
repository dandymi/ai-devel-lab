# Template Java (Spring Boot, Maven)

- `ci.yml`: JDK 21 Temurin, `mvn -B verify` (test + package), build/push immagine.
- `Dockerfile`: JRE 21 alpine, copia il fat-jar da `target/`.
- Segreti: `REGISTRY_USER`, `REGISTRY_PASSWORD`.
- Per Gradle: `gradle/actions/setup-gradle@v4` + `./gradlew build`.
