services:
  github-runner:
    image: ghcr.io/actions/actions-runner:latest
    container_name: github-runner
    restart: unless-stopped
    environment:
      - RUNNER_ALLOW_RUNASROOT=1
    volumes:
      - "{{lab_root}}/ci/github-runner/work:/home/runner/_work"
      - "{{lab_root}}/ci/github-runner/diag:/home/runner/_diag"
      - /var/run/docker.sock:/var/run/docker.sock
    entrypoint:
      - /bin/sh
      - -lc
    command:
      - "./config.sh --url {{repo_url}} --token {{runner_token}} --unattended --replace --name devera-runner && exec ./run.sh"
