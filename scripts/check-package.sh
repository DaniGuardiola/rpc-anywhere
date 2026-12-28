#!/bin/sh
# Packs the package and checks the tarball, the way someone installing it gets it.
set -e

dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT

npm pack --pack-destination "$dir" # builds first, with prepack
mv "$dir"/*.tgz "$dir/package.tgz"

publint --strict "$dir/package.tgz"
attw "$dir/package.tgz" --profile esm-only

# Import it from outside this repository, so only its own dependencies are there.
cd "$dir"
echo "{}" > package.json
npm install --no-audit --no-fund ./package.tgz
node -e "import('$npm_package_name')"
