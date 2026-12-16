#!/usr/bin/env bash
# git log with GitHub Actions check status per commit (via gh CLI).
# Usage: scripts/ci-log.sh [count]     e.g. scripts/ci-log.sh 20
# Icons: ✅ all checks passed · ❌ failure · 🕑 running/queued
#        🚫 cancelled · ⚠️ mixed · ➖ no checks (not pushed / no CI run)
set -u

count="${1:-15}"
repo="$(gh repo view --json nameWithOwner --jq .nameWithOwner 2>/dev/null)" || {
  echo "error: gh not authenticated or not in a GitHub repo" >&2; exit 1; }

git log --format='%H %h %s' -n "$count" | while read -r full short subject; do
  # Aggregate check-runs of this commit in one jq pass.
  status="$(gh api "repos/${repo}/commits/${full}/check-runs" \
    --jq '[.check_runs[] | (.conclusion // .status)] as $c
          | if ($c | length) == 0 then "none"
            elif any($c[]; . == "failure" or . == "timed_out" or . == "action_required") then "failure"
            elif any($c[]; . == "in_progress" or . == "queued" or . == "requested" or . == "waiting" or . == "pending") then "running"
            elif any($c[]; . == "cancelled") then "cancelled"
            elif all($c[]; . == "success" or . == "skipped" or . == "neutral") then "success"
            else "mixed" end' 2>/dev/null || echo none)"

  case "$status" in
    success)   icon="✅" ;;
    failure)   icon="❌" ;;
    running)   icon="🕑" ;;
    cancelled) icon="🚫" ;;
    mixed)     icon="⚠️" ;;
    *)         icon="➖" ;;
  esac
  printf '%s %s  %s\n' "$icon" "$short" "$subject"
done
