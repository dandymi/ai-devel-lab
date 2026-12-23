services:
  gitlab:
    image: gitlab/gitlab-ce:latest
    container_name: gitlab
    restart: unless-stopped
    hostname: "{{git_host}}"
    environment:
      GITLAB_OMNIBUS_CONFIG: "external_url '{{external_url}}'; gitlab_rails['gitlab_shell_ssh_port'] = {{ssh_port}}"
    ports:
      - "{{git_port}}:80"
      - "{{ssh_port}}:22"
    volumes:
      - "{{lab_root}}/git/gitlab/config:/etc/gitlab"
      - "{{lab_root}}/git/gitlab/logs:/var/log/gitlab"
      - "{{lab_root}}/git/gitlab/data:/var/opt/gitlab"
    shm_size: 256m
