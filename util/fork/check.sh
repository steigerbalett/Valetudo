#!/usr/bin/env bash
# Everything that has to pass before there can be a release
set -euo pipefail

npm ci
npm run generate_code --workspace=backend
npm run ts-check_all
npm run lint_all
npm test --workspace=backend
[ ! -f util/i18n/translator_test.mjs ] || node --test util/i18n/translator_test.mjs
