#!/bin/bash
set -eu
cd "$(dirname "$0")"
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
{ echo 'typealias Dict = [String:Any]'; sed '/^extension Server/,$d' QRPanel.swift; cat qr-config-test.swift; } > "$dir/main.swift"
swiftc "$dir/main.swift" -o "$dir/test"
"$dir/test"
