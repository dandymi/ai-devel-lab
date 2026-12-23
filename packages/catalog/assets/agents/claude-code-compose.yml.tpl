services:
  claude-code:
    image: node:22-bookworm
    container_name: agent-claude-code
    restart: unless-stopped
    working_dir: /workspace
    environment:
      - HOME=/root
      - NPM_CONFIG_PREFIX=/opt/npm
      - PATH=/opt/npm/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
    volumes:
      - "{{lab_root}}/devel/workspace:/workspace"
      - "{{lab_root}}/agents/claude-code/home:/root"
      - "{{lab_root}}/agents/claude-code/npm:/opt/npm"
    command:
      - sh
      - -lc
      - "command -v claude >/dev/null 2>&1 || npm install -g @anthropic-ai/claude-code; exec sleep infinity"
