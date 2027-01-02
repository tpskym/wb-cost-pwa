#!/bin/bash
set -eu
cd "$(dirname "$0")"
ulimit -c 0
set -- "$HOME"/.gradle/wrapper/dists/gradle-8.13-bin/*/gradle-8.13/lib
lib="$1"
stdlib="$lib/kotlin-stdlib-2.0.21.jar"
test -f "$stdlib"
build="$(mktemp -d)"
trap 'rm -rf "$build"' EXIT
java -cp "$lib/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler \
    -no-stdlib -no-reflect -classpath "$stdlib" \
    ../android/app/src/main/java/ru/tpskym/workshop/QRWire.kt QRWireProbe.kt \
    -d "$build/probe.jar"
swiftc -O QRPair.swift qr-jvm-test.swift -o "$build/server"
"$build/server" "$build/probe.jar:$stdlib"
