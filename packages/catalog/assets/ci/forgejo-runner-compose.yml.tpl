services:
  forgejo-runner:
    image: code.forgejo.org/forgejo/runner:9
    container_name: forgejo-runner
    restart: unless-stopped
    volumes:
      - "{{lab_root}}/ci/forgejo-runner:/data"
      - /var/run/docker.sock:/var/run/docker.sock
    working_dir: /data
    command: forgejo-runner daemon --config /data/config.yml
