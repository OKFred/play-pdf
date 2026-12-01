#!/bin/sh
set -eu

# Chromium and its Node worker run as UID 12345. Its only TCP peer is the
# per-render HTTP/CONNECT brokers; reject every other IP protocol and port.
iptables -w -I OUTPUT 1 -m owner --uid-owner 12345 -j REJECT
iptables -w -I OUTPUT 1 -m owner --uid-owner 12345 -p tcp -d 127.0.0.1 --dport 19305:19404 -j ACCEPT
ip6tables -w -I OUTPUT 1 -m owner --uid-owner 12345 -j REJECT
export PDF_WORKER_ISOLATED=1
exec setpriv --bounding-set=-all,+setuid,+setgid --inh-caps=-all --ambient-caps=-all --no-new-privs -- "$@"
