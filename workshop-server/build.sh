set -eu
cd "$(dirname "$0")"
node bundle.cjs
app="${APP_PATH:-$HOME/Applications/Мастерская · Сервер.app}"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
swiftc -O main.swift Dashboard.swift PhoneReply.swift QRPair.swift QRPanel.swift -o build/WorkshopServer
cp Info.plist "$app/Contents/"
cp build/WorkshopServer "$app/Contents/MacOS/"
cp build/server.mjs "$app/Contents/Resources/"
codesign --force --sign - "$app"
codesign --verify "$app"
if [ -z "${APP_PATH:-}" ]; then
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$app"
fi
