services:
  qwen-code:
    image: node:22-bookworm
    container_name: agent-qwen-code
    restart: unless-stopped
    working_dir: /workspace
    environment:
      - HOME=/root
      - NPM_CONFIG_PREFIX=/opt/npm
      - PATH=/opt/npm/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
    volumes:
      - "{{lab_root}}/devel/workspace:/workspace"
      - "{{lab_root}}/agents/qwen-code/home:/root"
      - "{{lab_root}}/agents/qwen-code/npm:/opt/npm"
    command:
      - sh
      - -lc
      - "command -v qwen >/dev/null 2>&1 || npm install -g @qwen-code/qwen-code@latest; exec sleep infinity"
