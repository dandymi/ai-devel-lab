# NGINX reverse proxy — rendered by Devera (network/nginx)
# ingress_mode={{ingress_mode}} tls={{tls}} dns_provider={{dns_provider}}
# service routes (ports mode): {{service_ports}}
# Subdomains mode hostnames: <service>.<domain> (set the "domain" option; optional
# "subdomains" option overrides single services as service=hostname).

worker_processes auto;

events {
    worker_connections 1024;
}

http {
    server_tokens off;
    map $host $devera_route {
        default "";
    }

    # Subdomains mode: one server block per service (<service>.<domain>).
    # Ports mode: listen on {{http_port}} and forward each service_ports entry
    # (service=hostport) to its container, no DNS or subdomain needed.
    server {
        listen {{http_port}} default_server;
        server_name _;

        location / {
            return 200 "Devera nginx ingress ({{ingress_mode}}) - configure routes per service\n";
            add_header Content-Type text/plain;
        }
    }
}
