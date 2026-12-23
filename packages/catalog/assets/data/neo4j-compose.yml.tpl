services:
  neo4j:
    image: neo4j:5-community
    container_name: neo4j
    restart: unless-stopped
    env_file:
      - "{{lab_root}}/data/neo4j/.env"
    ports:
      - "127.0.0.1:{{http_port}}:7474"
      - "127.0.0.1:{{bolt_port}}:7687"
    volumes:
      - "{{lab_root}}/data/neo4j/data:/data"
      - "{{lab_root}}/data/neo4j/logs:/logs"
    environment:
      - NEO4J_server_memory_heap_max__size=512m
      - NEO4J_server_memory_pagecache_size=256m
