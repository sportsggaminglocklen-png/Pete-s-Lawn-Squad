#!/bin/sh
# Builds and runs the engine-independent tests. No Unreal needed.
set -e
cd "$(dirname "$0")"
Out="$(mktemp -d)"; trap 'rm -rf "$Out"' EXIT
"${CXX:-c++}" -std=c++20 -O1 -Wall -Wextra -Wshadow -Werror -I../Plugins/Gridiron27/Source/Gridiron27/Public CoreTests.cpp -o "$Out/tests"
"$Out/tests" "$@"
