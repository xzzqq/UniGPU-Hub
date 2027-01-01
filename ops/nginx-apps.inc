# Optional locations inside the HTTPS server in nginx-gateway.conf.
# Do not forward console cookies on this public host.
location ~ "^/api/apps/[a-f0-9]{16}/(api|mcp|web|embed)$" {
    limit_except GET POST { deny all; }
    proxy_pass http://127.0.0.1:8787;
}
location ~ "^/(apps|embed)/[a-f0-9]{16}$" {
    limit_except GET { deny all; }
    proxy_pass http://127.0.0.1:8787;
}
location ~ "^/(chat-app[.](css|js)|logo[.]svg)$" {
    limit_except GET { deny all; }
    proxy_pass http://127.0.0.1:8787;
}
