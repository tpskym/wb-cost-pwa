#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
sdk="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
tools="$sdk/build-tools/36.0.0"
jar="$sdk/platforms/android-36/android.jar"
d=build/preview120
res=app/src/main/res
mkdir -p "$d"/{classes,res/layout,res/drawable}
cp "$res"/layout/preview_*.xml "$d/res/layout/"
cp "$res"/drawable/{badge_*,dash_*,ic_refresh,metric_panel,sample_*}.xml "$d/res/drawable/"
cat >"$d/AndroidManifest.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="test.local.previews">
 <uses-sdk android:minSdkVersion="28" android:targetSdkVersion="35"/>
 <application android:debuggable="true"><activity android:name=".RenderPreviews" android:exported="true"/></application>
</manifest>
XML
"$tools/aapt2" compile --dir "$d/res" -o "$d/res.zip"
"$tools/aapt2" link -I "$jar" --manifest "$d/AndroidManifest.xml" -o "$d/demo.apk" "$d/res.zip"
javac --release 11 -classpath "$jar" -d "$d/classes" scripts/RenderPreviews.java
"$tools/d8" --lib "$jar" --min-api 28 --output "$d" "$d/classes/test/local/previews/RenderPreviews.class"
(cd "$d" && zip -q demo.apk classes.dex)
# Only render on an emulator. apksigner prompts for the local debug-store
# password unless a CI runner provides it through the environment.
serial="${ANDROID_SERIAL:-emulator-5580}"
case "$serial" in emulator-*) ;; *) echo "Use an Android emulator for previews" >&2; exit 1 ;; esac
function previewDevice(){ "$sdk/platform-tools/adb" -s "$serial" "$@"; }
signPreview=("$tools/apksigner" sign --ks "$HOME/.android/debug.keystore")
if [[ -n "${ANDROID_DEBUG_STORE_PASSWORD:-}" ]]; then
 signPreview+=(--ks-pass env:ANDROID_DEBUG_STORE_PASSWORD)
fi
"${signPreview[@]}" --out "$d/test.apk" "$d/demo.apk"
previewDevice install -r "$d/test.apk"
names="ads,sales,wb,ozon,trend,wb_trend,ozon_trend,rolling,wb_rolling,ozon_rolling,today,cart,combined,promotion,finance,finance_current,finance_previous,buyouts"
if [[ "${1:-}" == ads ]]; then names=ads; fi
if [[ "${1:-}" == daily ]]; then names=trend,wb_trend,ozon_trend,buyouts; fi
if [[ "${1:-}" == buyouts ]]; then names=buyouts; fi
if [[ "${1:-}" == months ]]; then names=finance_current,finance_previous; fi
if [[ "${1:-}" == finance ]]; then names=finance; fi
if [[ "${1:-}" == promotion ]]; then names=promotion; fi
previewDevice shell am start -W -n test.local.previews/.RenderPreviews --es names "$names"
sleep 1
previewDevice shell run-as test.local.previews ls files/done
for name in ${names//,/ }; do
 for size in small preview; do
  file="${size}_$name.png"
  previewDevice exec-out run-as test.local.previews cat "files/$file" > "$d/$file"
  file "$d/$file" | grep 'PNG image' >/dev/null
 done
done
for name in ${names//,/ }; do cp "$d/preview_$name.png" "$res/drawable-xhdpi/"; done
