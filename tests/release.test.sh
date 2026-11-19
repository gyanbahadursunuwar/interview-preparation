#!/usr/bin/env bash
set -euo pipefail

# Exercise the production script in a disposable tree with a fake HTTPS endpoint.
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
mkdir -p "$scratch/site" "$scratch/build" "$scratch/bin"
sed "s|^base=/var/www/interview$|base=$scratch/site|" scripts/release.sh > "$scratch/release.sh"
pages=(index.html 'C#/csharp.html' DSA/algorithms.html DSA/question-tracker.html
       DSA/program.html DSA/interview-questions.html HLD/hld.html LLD/lld.html)
for page in "${pages[@]}"; do
  mkdir -p "$(dirname "$scratch/site/$page")" "$(dirname "$scratch/build/$page")"
  printf 'old %s\n' "$page" > "$scratch/site/$page"
  printf 'new %s\n' "$page" > "$scratch/build/$page"
done
cat > "$scratch/bin/curl" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
[[ ! -e $TEST_ROOT/fail-http ]] || exit 22
headers= output= url=
while (( $# )); do
  case $1 in
    -D) headers=$2; shift 2 ;;
    -o) output=$2; shift 2 ;;
    --max-time|-H|-w) shift 2 ;;
    https://*) url=$1; shift ;;
    *) shift ;;
  esac
done
if [[ $url == */.git/config || $url == */README.md ]]; then printf 404; exit; fi
page=${url#https://gyansunuwar.duckdns.org/interview/}
page=${page%%\?*}
page=${page//%23/#}
page=${page:-index.html}
printf 'Content-Type: text/html\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\n' > "$headers"
cp "$TEST_ROOT/site/current/$page" "$output"
printf 200
MOCK
chmod +x "$scratch/bin/curl"
export PATH="$scratch/bin:$PATH" TEST_ROOT="$scratch"
bash "$scratch/release.sh" seed baseline
version=1111111111111111111111111111111111111111
next=2222222222222222222222222222222222222222

# An incomplete build must not affect the baseline.
mv "$scratch/build/HLD/hld.html" "$scratch/held.html"
if bash "$scratch/release.sh" publish "$version" "$scratch/build"; then exit 1; fi
test "$(readlink "$scratch/site/current")" = releases/baseline
test ! -d "$scratch/site/releases/$version"
mv "$scratch/held.html" "$scratch/build/HLD/hld.html"

bash "$scratch/release.sh" publish "$version" "$scratch/build"
test "$(readlink "$scratch/site/current")" = "releases/$version"

# HTTPS failure after switching must restore the previous version.
touch "$scratch/fail-http"
if bash "$scratch/release.sh" publish "$next" "$scratch/build"; then exit 1; fi
test "$(readlink "$scratch/site/current")" = "releases/$version"
rm "$scratch/fail-http"
bash "$scratch/release.sh" rollback baseline
test "$(readlink "$scratch/site/current")" = releases/baseline
bash "$scratch/release.sh" rollback "$version"
test "$(readlink "$scratch/site/current")" = "releases/$version"
printf 'Release failure, HTTPS rollback, and manual rollback checks passed.\n'
