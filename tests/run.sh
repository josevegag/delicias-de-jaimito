#!/bin/sh
set -eu
trap 'rm -rf .order-test' EXIT
./node_modules/.bin/tsc --ignoreConfig --target es2022 --module commonjs --moduleResolution node --ignoreDeprecations 6.0 --esModuleInterop --resolveJsonModule --skipLibCheck --types node --rootDir app --outDir .order-test app/api/*/route.ts
node --test tests/orders.cjs
