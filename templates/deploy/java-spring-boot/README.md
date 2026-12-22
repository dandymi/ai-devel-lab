# Java template (Spring Boot, Maven)

- `ci.yml`: JDK 21 Temurin, `mvn -B verify` (test + package), image build/push.
- `Dockerfile`: JRE 21 alpine, copies the fat-jar from `target/`.
- Secrets: `REGISTRY_USER`, `REGISTRY_PASSWORD`.
- For Gradle: `gradle/actions/setup-gradle@v4` + `./gradlew build`.
