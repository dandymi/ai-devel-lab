services:
  goose:
    image: debian:bookworm-slim
    container_name: agent-goose
    restart: unless-stopped
    working_dir: /workspace
    environment:
      - HOME=/root
      - PATH=/root/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
    volumes:
      - "{{lab_root}}/devel/workspace:/workspace"
      - "{{lab_root}}/agents/goose/home:/root"
    command:
      - sh
      - -lc
      - "command -v goose >/dev/null 2>&1 || (apt-get update -qq && apt-get install -y -qq curl ca-certificates && curl -fsSL https://github.com/block/goose/releases/download/stable/download_cli.sh | CONFIGURE=false bash); exec sleep infinity"
