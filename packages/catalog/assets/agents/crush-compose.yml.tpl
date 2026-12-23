services:
  crush:
    image: node:22-bookworm
    container_name: agent-crush
    restart: unless-stopped
    working_dir: /workspace
    environment:
      - HOME=/root
      - NPM_CONFIG_PREFIX=/opt/npm
      - PATH=/opt/npm/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
    volumes:
      - "{{lab_root}}/devel/workspace:/workspace"
      - "{{lab_root}}/agents/crush/home:/root"
      - "{{lab_root}}/agents/crush/npm:/opt/npm"
    command:
      - sh
      - -lc
      - "command -v crush >/dev/null 2>&1 || npm install -g @charmland/crush; exec sleep infinity"
