#!/usr/bin/env bash
#
# Merges the newest release of Valetudo.
#
# 1. "dev" is moved to the new release. It never contains anything else
# 2. The release is merged into "main". The result is only pushed if there are no conflicts and all checks pass
# 3. Otherwise, there will be a pull request to do the rest by hand
#
# Requires: GITHUB_REPOSITORY, GH_TOKEN and a full clone
# Usage:    sync_upstream.sh <command that runs all checks>
# Writes "result=none|waiting|merged|conflict|failed" and "tag=<tag>" to $GITHUB_OUTPUT
#
set -euo pipefail

CHECK_COMMAND="$1"
UPSTREAM="Hypfer/Valetudo"
UPSTREAM_URL="${UPSTREAM_URL:-https://github.com/$UPSTREAM.git}"
OUTPUT="${GITHUB_OUTPUT:-/dev/stdout}"
SUMMARY="${GITHUB_STEP_SUMMARY:-/dev/stdout}"

finish() {
    echo "result=$1" >> "$OUTPUT"
    echo "$2" >> "$SUMMARY"
}

create_pull_request() {
    git push --force origin "$1:refs/heads/$BRANCH"
    gh pr create --repo "$GITHUB_REPOSITORY" --base main --head "$BRANCH" --title "Valetudo $TAG übernehmen" --body "$2"
}

TAG="$(gh api "repos/$UPSTREAM/releases/latest" --jq .tag_name)"
if ! [[ "$TAG" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo "Unexpected tag of the newest Valetudo release: $TAG" >&2
    exit 1
fi
BRANCH="sync/$TAG"
echo "tag=$TAG" >> "$OUTPUT"

git fetch --quiet origin
git fetch --quiet --no-tags "$UPSTREAM_URL" "refs/tags/$TAG"
UPSTREAM_COMMIT="$(git rev-parse 'FETCH_HEAD^{commit}')"

if ! git merge-base --is-ancestor "$UPSTREAM_COMMIT" origin/dev; then
    if ! git merge-base --is-ancestor origin/dev "$UPSTREAM_COMMIT"; then
        echo "\"dev\" contains commits that aren't part of Valetudo. It must only ever contain the original" >&2
        exit 1
    fi

    git push origin "$UPSTREAM_COMMIT:refs/heads/dev"
fi

if git merge-base --is-ancestor "$UPSTREAM_COMMIT" origin/main; then
    finish none "Valetudo $TAG ist bereits enthalten."
    exit 0
fi

if git show-ref --quiet --verify "refs/remotes/origin/$BRANCH"; then
    finish waiting "Der Pull Request für Valetudo $TAG (Branch \`$BRANCH\`) ist noch offen."
    exit 0
fi

git checkout --quiet --detach origin/main
if ! git merge --no-ff -X patience -m "Merge Valetudo $TAG" "$UPSTREAM_COMMIT"; then
    # This file is generated, so there's no need for anyone to have a look at that
    if [[ "$(git diff --name-only --diff-filter=U)" == "package-lock.json" ]]; then
        git checkout --theirs package-lock.json
        npm install --package-lock-only --ignore-scripts
        git add package-lock.json
        git commit --quiet --no-edit
    else
        CONFLICTS="$(git diff --name-only --diff-filter=U | sed 's/^/- /')"
        git merge --abort

        create_pull_request "$UPSTREAM_COMMIT" "Valetudo $TAG konnte nicht automatisch übernommen werden, da es Konflikte gibt:

$CONFLICTS

Unten auf „Resolve conflicts“ klicken oder lokal lösen, dann diesen Pull Request mit „Create a merge commit“ mergen. Danach wird automatisch ein Entwurf für das neue Release gebaut."
        finish conflict "Valetudo $TAG hat Konflikte. Bitte den Pull Request ansehen."
        exit 0
    fi
fi

if ! bash -c "$CHECK_COMMAND"; then
    create_pull_request HEAD "Valetudo $TAG lässt sich ohne Konflikte mergen, danach schlagen aber Prüfungen fehl. Welche das sind, steht im Log des Workflows."
    finish failed "Mit Valetudo $TAG schlagen Prüfungen fehl. Bitte den Pull Request ansehen."
    exit 0
fi

git push origin "HEAD:refs/heads/main"
finish merged "Valetudo $TAG wurde in \`main\` übernommen."
