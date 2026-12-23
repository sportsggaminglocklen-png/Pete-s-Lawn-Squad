#!/bin/sh
# Builds and runs the engine-independent tests. No Unreal needed.
cd "$(dirname "$0")" || exit 1
Out="$(mktemp -d)"; trap 'rm -rf "$Out"' EXIT
Run() {
	"${CXX:-c++}" -std=c++20 -O2 -Wall -Wextra -Wshadow -Werror -I../Plugins/Gridiron27/Source/Gridiron27/Public "$1.cpp" -o "$Out/$1" && "$Out/$1"
}
Run CoreTests > "$Out/core.log" 2>&1 & Core=$!
Run PlayTests; Play=$?
wait $Core; Core=$?
cat "$Out/core.log"
[ $Core = 0 ] && [ $Play = 0 ]
