services:
  jenkins:
    image: jenkins/jenkins:lts-jdk21
    container_name: jenkins
    restart: unless-stopped
    user: root
    ports:
      - "127.0.0.1:{{port}}:8080"
      - "127.0.0.1:{{agent_port}}:50000"
    volumes:
      - "{{lab_root}}/ci/jenkins/home:/var/jenkins_home"
      - /var/run/docker.sock:/var/run/docker.sock
    environment:
      - JAVA_OPTS=-Djenkins.install.runSetupWizard=true
