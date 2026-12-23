services:
  copilot-cli:
    image: node:22-bookworm
    container_name: agent-copilot-cli
    restart: unless-stopped
    working_dir: /workspace
    environment:
      - HOME=/root
      - NPM_CONFIG_PREFIX=/opt/npm
      - PATH=/opt/npm/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
    volumes:
      - "{{lab_root}}/devel/workspace:/workspace"
      - "{{lab_root}}/agents/copilot-cli/home:/root"
      - "{{lab_root}}/agents/copilot-cli/npm:/opt/npm"
    command:
      - sh
      - -lc
      - "command -v copilot >/dev/null 2>&1 || npm install -g @github/copilot; exec sleep infinity"
