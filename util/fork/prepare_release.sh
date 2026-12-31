#!/usr/bin/env bash
#
# Determines version, notes and whether or not the next release of this fork should be a draft.
#
# Version: Version of Valetudo this is based on + the next free number, such as 2026.12.0-DESB01.
#          The number starts again with every new version of Valetudo.
# Draft:   As long as there is no published release for a new version of Valetudo, there will only be drafts,
#          as these should be tested first. Publishing one of them ends that.
#
# Requires: GITHUB_REPOSITORY, GH_TOKEN and a full clone
# Usage:    prepare_release.sh <output directory> [draft|publish]
#
set -euo pipefail

OUT="$1"
MODE="${2:-}"
UPSTREAM="Hypfer/Valetudo"

BASE="$(node -p 'require("./package.json").version')"
BASE="${BASE%%-DESB*}"
if ! [[ "$BASE" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo "Unexpected version in package.json: $BASE" >&2
    exit 1
fi

# Drafts don't have a tag yet. Each line is "<tag>\t<true if draft>"
RELEASES="$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases?per_page=100" --jq '.[] | [.tag_name, .draft] | @tsv' | grep -E '^[0-9.]+-DESB[0-9]+[[:space:]]' || true)"
TAGS="$( (cut -f 1 <<< "$RELEASES"; git ls-remote --tags origin | sed -nE 's|.*refs/tags/([^^]+).*|\1|p') | sort -u)"

LAST="$(sed -nE "s/^${BASE//./\\.}-DESB([0-9]+)$/\1/p" <<< "$TAGS" | sort -n | tail -n 1)"
VERSION="$BASE-DESB$(printf '%02d' $(( 10#${LAST:-0} + 1 )))"

PUBLISHED="$(awk -F '\t' '$2 == "false" {print $1}' <<< "$RELEASES")"
DRAFT=false
if [[ "$MODE" == "draft" ]]; then
    DRAFT=true
elif [[ "$MODE" != "publish" && -n "$PUBLISHED" ]] && ! grep -q "^${BASE//./\\.}-DESB" <<< "$PUBLISHED"; then
    DRAFT=true
fi

mkdir -p "$OUT"
{
    echo "Basis: [Valetudo $BASE](https://github.com/$UPSTREAM/releases/tag/$BASE)"
    echo
    echo "## Änderungen"
    echo

    PREVIOUS="$(git describe --tags --match '*-DESB*' --abbrev=0 HEAD 2> /dev/null || true)"
    if [[ -z "$PREVIOUS" ]]; then
        # Everything that isn't part of Valetudo
        git log --no-merges --max-count=60 --pretty='- %s' "origin/dev..HEAD"
    else
        [[ "${PREVIOUS%%-DESB*}" == "$BASE" ]] || echo "- Neue Valetudo-Version $BASE übernommen"
        git log --no-merges --max-count=60 --pretty='- %s' "$PREVIOUS..HEAD" --not origin/dev
    fi
} > "$OUT/notes.md"

echo "$VERSION" > "$OUT/version"
echo "$DRAFT" > "$OUT/draft"
echo "Version $VERSION (draft: $DRAFT)"
