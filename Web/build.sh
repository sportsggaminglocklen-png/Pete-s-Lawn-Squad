#!/bin/sh
# Compiles the C++ game core for the browser. Needs the zig C++ compiler: pip install ziglang
set -e
cd "$(dirname "$0")"
${PYTHON:-python3} -m ziglang c++ -target wasm32-wasi -mexec-model=reactor -std=c++20 -O2 -s -fno-exceptions \
	-I../Plugins/Gridiron27/Source/Gridiron27/Public wasm/shim.cpp -o site/data/core.wasm
ls -l site/data/core.wasm
