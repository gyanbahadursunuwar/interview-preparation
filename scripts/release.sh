#!/usr/bin/env bash
set -euo pipefail
umask 022

base=/var/www/interview
site=https://gyansunuwar.duckdns.org/interview
pages=(index.html 'C#/csharp.html' DSA/algorithms.html DSA/question-tracker.html
       DSA/program.html DSA/interview-questions.html HLD/hld.html LLD/lld.html)

fail() { printf '%s\n' "$*" >&2; exit 1; }
mode=${1:-}
version=${2:-}
[[ $version =~ ^[0-9a-f]{40}$ || $version == baseline ]] || fail 'Pass a full commit SHA or baseline.'
[[ -d $base && -O $base && $(realpath -e -- "$base") == "$base" ]] || fail "Run as the owner of $base."
exec 9>"$base/.release.lock"
flock -w 30 9
mkdir -p -- "$base/releases"
[[ ! -L $base/releases ]] || fail 'The releases directory must be a real directory.'

current=$base/current
previous=
if [[ -L $current ]]; then
  previous=$(readlink -- "$current")
  [[ $previous =~ ^releases/([0-9a-f]{40}|baseline)$ && -d $base/$previous && ! -L $base/$previous ]] ||
    fail 'Invalid current release pointer.'
elif [[ -e $current ]]; then
  fail 'current must be a symlink.'
fi

scratch=$(mktemp -d "$base/.release.XXXXXX")
restore=0
switch_to() {
  rm -f -- "$scratch/current" || return
  ln -s -- "$1" "$scratch/current" || return
  mv -Tf -- "$scratch/current" "$current"
}
cleanup() {
  status=$?
  trap - EXIT
  if (( restore )); then
    if switch_to "$previous"; then
      printf 'Restored %s\n' "$previous" >&2
    else
      printf 'Rollback failed. Restore %s manually.\n' "$previous" >&2
      status=1
    fi
  fi
  rm -rf -- "$scratch"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

target=releases/$version
release=$base/$target
case $mode in
  seed|publish)
    if [[ $mode == seed ]]; then
      [[ -z $previous && $version == baseline ]] || fail 'Seed only before the first release.'
      source=$base
    else
      [[ -n $previous && $version != baseline && -n ${3:-} ]] || fail 'Seed a baseline first and pass the build directory.'
      source=$3
    fi
    if [[ ! -e $release && ! -L $release ]]; then
      mkdir "$scratch/pages"
      for page in "${pages[@]}"; do
        [[ -f $source/$page && ! -L $source/$page ]] || fail "Missing or symlinked page: $page"
        install -D -m 644 -- "$source/$page" "$scratch/pages/$page"
        cmp -- "$source/$page" "$scratch/pages/$page"
      done
      mv -T -- "$scratch/pages" "$release"
    fi
    [[ -d $release && ! -L $release ]] || fail 'Invalid release directory.'
    for page in "${pages[@]}"; do cmp -- "$source/$page" "$release/$page"; done
    ;;
  rollback)
    [[ -n $previous && -d $release && ! -L $release ]] || fail 'Release not found.'
    for page in "${pages[@]}"; do
      [[ -f $release/$page && ! -L $release/$page ]] || fail "Incomplete release: $page"
    done
    ;;
  *) fail 'Usage: release.sh seed baseline | publish SHA BUILD_DIR | rollback SHA_OR_BASELINE' ;;
esac

if [[ -n $previous && $previous != "$target" ]]; then restore=1; fi
switch_to "$target"
if [[ $mode == publish ]]; then
  for page in "${pages[@]}"; do
    url=${page//'#'/%23}
    [[ $page != index.html ]] || url=
    status=$(curl -fsS --max-time 15 -H 'Cache-Control: no-cache' -D "$scratch/headers" \
      -o "$scratch/body" -w '%{http_code}' "$site/$url?release=$version")
    [[ $status == 200 ]] || fail "Unexpected HTTP status for $page: $status"
    grep -qi '^content-type: text/html' "$scratch/headers"
    grep -qi '^x-content-type-options: nosniff' "$scratch/headers"
    grep -qi '^x-frame-options: DENY' "$scratch/headers"
    cmp -- "$release/$page" "$scratch/body"
  done
  for path in .git/config README.md; do
    status=$(curl -sS --max-time 15 -o /dev/null -w '%{http_code}' "$site/$path")
    [[ $status == 403 || $status == 404 ]] || fail "Unexpected HTTP status for $path: $status"
  done
fi
restore=0
printf 'Active release: %s (previous: %s)\n' "$version" "${previous#releases/}"
