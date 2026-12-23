services:
  aider:
    image: python:3.12-slim
    container_name: agent-aider
    restart: unless-stopped
    working_dir: /workspace
    environment:
      - HOME=/root
      - PATH=/root/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
    volumes:
      - "{{lab_root}}/devel/workspace:/workspace"
      - "{{lab_root}}/agents/aider/home:/root"
    command:
      - sh
      - -lc
      - "command -v aider >/dev/null 2>&1 || (pip install --quiet aider-install && /root/.local/bin/aider-install); exec sleep infinity"
