#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
command -v gradle >/dev/null 2>&1 || { echo "Gradle 8.10.2+ bulunamadi." >&2; exit 1; }
java -version 2>&1 | grep -q '21\.' || { echo "JDK 21 gerekli." >&2; exit 1; }
gradle --no-daemon clean shadowJar
test -f build/libs/lamanor-skin-bridge-1.0.0.jar
echo "Plugin: $(pwd)/build/libs/lamanor-skin-bridge-1.0.0.jar"
