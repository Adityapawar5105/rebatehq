#!/usr/bin/env bash
# A real Redis behind an Upstash-compatible address, so that a gate runs with production's fail-closed rate limiter. The same steps as in ci.yml and in
# the "Two local accounts" job, for the team simulation. Afterwards the limiter answers on http://127.0.0.1:8078 with the token ci-srh-token.
set -euo pipefail
docker network create invite-gate >/dev/null 2>&1 || :
# No --rm: if a container exits, its log is still there to read below.
docker run -d --name invite-redis --network invite-gate redis:7-alpine >/dev/null
docker run -d --name invite-srh --network invite-gate -p 8079:80 -e SRH_MODE=env -e SRH_TOKEN=ci-srh-token -e SRH_CONNECTION_STRING=redis://invite-redis:6379 hiett/serverless-redis-http:latest >/dev/null
# CI #299: ask on 127.0.0.1 (localhost may resolve to ::1) with the JSON body an Upstash client sends, and show
# the containers and their logs if the limiter never answers.
srh_ping() { curl -s --max-time 3 -X POST -H "Authorization: Bearer ci-srh-token" -H "Content-Type: application/json" -d '["PING"]' http://127.0.0.1:8079 2>/dev/null | grep -q PONG; }
for i in $(seq 1 90); do srh_ping && break; sleep 1; done
if ! srh_ping; then
  echo "::error::The Upstash-compatible limiter did not start."
  docker ps -a --filter name=invite- --format "{{.Names}} {{.Status}} {{.Ports}}" || :
  docker logs invite-srh 2>&1 | tail -n 40 || :
  docker logs invite-redis 2>&1 | tail -n 10 || :
  curl -s -i --max-time 3 -X POST -H "Authorization: Bearer ci-srh-token" -H "Content-Type: application/json" -d '["PING"]' http://127.0.0.1:8079 || :
  exit 1
fi
# CI #301: open-source Redis refuses the limiter's Upstash-only `#!lua flags=allow-key-locking` script line;
# scripts/ci-upstash-shim.mjs removes that line and forwards everything else to the endpoint above.
node scripts/ci-upstash-shim.mjs > "$RUNNER_TEMP/upstash-shim.log" 2>&1 &
for i in $(seq 1 30); do curl -s --max-time 3 -X POST -H "Authorization: Bearer ci-srh-token" -H "Content-Type: application/json" -d '["PING"]' http://127.0.0.1:8078 2>/dev/null | grep -q PONG && break; sleep 1; done
curl -s --max-time 3 -X POST -H "Authorization: Bearer ci-srh-token" -H "Content-Type: application/json" -d '["PING"]' http://127.0.0.1:8078 | grep -q PONG || { echo "::error::The limiter shim did not start."; cat "$RUNNER_TEMP/upstash-shim.log"; exit 1; }
