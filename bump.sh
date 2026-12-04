#!/bin/sh
# Run before every commit: gives the deploy a new version, so open pages reload themselves.
cd "$(dirname "$0")" || exit 1
v=$(date +%s)
echo "{\"v\":\"$v\"}" > version.json
sed -i "s/^const CACHE = .*/const CACHE = 'sneak-$v';/" sw.js
