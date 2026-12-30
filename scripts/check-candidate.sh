#!/usr/bin/env bash
set -euo pipefail
: "${TOOLS:?path to isolated axe-core and web-vitals dependencies}"
: "${EVIDENCE:?empty temporary diagnostic directory}"
: "${SQL_HOST:?disposable PostgreSQL required}"
[[ "$SQL_HOST" == 127.0.0.1 && "${SQL_DB_NAME:-}" == replay_ci ]] || exit 2
[[ -z "${PYTHONOPTIMIZE:-}" ]] || exit 2
unset NODE_ENV
sha=$(git rev-parse HEAD)
echo "Candidate $sha"
node --version
bun --version
python3 --version
chromium --version
ffmpeg -version | head -n 1
ffprobe -version | head -n 1
tmp=$(mktemp -d)
container="replay-check-$$"
image="replay-check:${sha}-$$"
pids=()
cleanup() {
  for pid in "${pids[@]}"; do kill -- "-$pid" 2>/dev/null || true; done
  docker rm -f "$container" >/dev/null 2>&1 || true
  docker image rm "$image" >/dev/null 2>&1 || true
  rm -rf -- "$tmp"
}
trap cleanup EXIT

check() {
  python3 scripts/candidate-evidence.py "$@"
}
check self-test python3 scripts/test-candidate-evidence.py
check install bun install --frozen-lockfile
check types npm run lint
mapfile -t tests < <(find src server -name '*.test.ts' | sort)
(("${#tests[@]}" > 0))
check unit node_modules/.bin/tsx --test --test-concurrency=3 "${tests[@]}"
check build npm run build
check media python3 scripts/check-media.py

start() {
  local port=$1
  shift
  PORT=$port setsid "$@" >/dev/null 2>&1 &
  pids+=("$!")
}
ready() {
  check startup curl -fsS --retry 20 --retry-delay 1 --retry-all-errors --retry-max-time 60 --max-time 8 "$1/api/media/ready"
}
start 3100 node_modules/.bin/tsx server.ts
start 3101 env NODE_ENV=production node server.ts
dev=http://127.0.0.1:3100
prod=http://127.0.0.1:3101
ready "$dev"
ready "$prod"
check browser python3 scripts/browser-smoke.py "$dev" "$prod" --rounds 5
check accessibility python3 scripts/candidate-browser.py "$dev" "$TOOLS/axe-core/axe.min.js"
visual=()
if [[ ${REPLAY_VISUAL_APPROVED:-false} == true ]]; then
  visual+=(--approved)
else
  echo "No approved visual comparison enabled"
fi
check accessibility python3 scripts/candidate-browser.py "$prod" "$TOOLS/axe-core/axe.min.js" "${visual[@]}"
check routes python3 scripts/route-cost.py "$prod" "$TOOLS/web-vitals/dist/web-vitals.iife.js" --output "$tmp/routes.json"
check docker docker build --secret id=ca,src=/etc/ssl/certs/ca-certificates.crt -t "$image" .
check docker docker run -d --name "$container" -e PORT=3000 -p 127.0.0.1:3102:3000 "$image"
ready http://127.0.0.1:3102
check browser python3 scripts/browser-smoke.py http://127.0.0.1:3102 --rounds 5
