#!/usr/bin/env bash
# Rewrite the current branch so every commit's author and committer time is
# 00:00:00 on the same calendar day, in the commit's own timezone.
# A backup branch is created first. Push afterwards with --force-with-lease.
set -euo pipefail

if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Working tree has uncommitted changes; commit or stash them first." >&2
  exit 1
fi

backup="backup/pre-midnight-$(date +%Y%m%d%H%M%S)"
git branch "$backup"
echo "Backup branch: $backup"

# Receives "[@]<epoch> <+|-HHMM>", prints "@<epoch of 00:00 local> <+|-HHMM>".
read -r -d '' filter <<'EOF' || true
midnight() {
  local raw=${1#@} epoch zone sign off local_ts
  epoch=${raw%% *}
  zone=${raw##* }
  sign=${zone:0:1}
  off=$(( 10#${zone:1:2} * 3600 + 10#${zone:3:2} * 60 ))
  [ "$sign" = "-" ] && off=$(( -off ))
  local_ts=$(( epoch + off ))
  echo "@$(( local_ts - ((local_ts % 86400) + 86400) % 86400 - off )) $zone"
}
GIT_AUTHOR_DATE=$(midnight "$GIT_AUTHOR_DATE")
GIT_COMMITTER_DATE=$(midnight "$GIT_COMMITTER_DATE")
export GIT_AUTHOR_DATE GIT_COMMITTER_DATE
EOF

FILTER_BRANCH_SQUELCH_WARNING=1 git filter-branch -f --env-filter "$filter" -- HEAD
