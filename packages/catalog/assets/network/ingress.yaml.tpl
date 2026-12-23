# Traefik ingress controller — static configuration rendered by Devera (network/ingress)
# ingress_mode={{ingress_mode}} tls={{tls}} dns_provider={{dns_provider}}
# ports mode routes (service=hostport): {{service_ports}}
# Subdomains mode: <service>.<domain> (set the "domain" option; optional "subdomains" overrides).

entryPoints:
  web:
    address: ":{{http_port}}"
  websecure:
    address: ":{{https_port}}"

providers:
  docker:
    exposedByDefault: false
    network: common
  file:
    filename: /etc/traefik/dynamic.yml
    watch: true

api:
  dashboard: true

log:
  level: INFO

# TLS notes:
#   tls=tailscale -> certificate served by tailscale serve or internal CA
#   tls=acme      -> add a certResolvers block (DNS-01 for desec/duckdns/cloudflare, or sslipio/nipio HTTP-01)
#   tls=off       -> plain HTTP only (ports mode)
