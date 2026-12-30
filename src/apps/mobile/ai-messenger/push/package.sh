#!/usr/bin/env bash
# Run in a shell configured for the chosen platform's NSH / SDK version.
set -euo pipefail
cd "$(dirname "$0")/.."
target=${1:?Specify ios, ios-simulator, android or harmonyos}
shift
case "$target" in
  ios|ios-simulator)
    case "${BIFANG_APNS_ENV:-production}" in
      production|sandbox) ;;
      *) echo "Use sandbox or production for BIFANG_APNS_ENV" >&2; exit 2 ;;
    esac
    nsh package . --target "$target" --name 毕方 --out ".nsh/push-$target" "$@"
    ;;
  android)
    nsh --version | grep -F '0.11.0' >/dev/null || { echo "Expected NSH 0.11.0" >&2; exit 2; }
    nsh package . --target android --name 毕方 --out .nsh/out-im-android "$@"
    "${GRADLE:-gradle}" -p push/android "${ANDROID_TASK:-assembleDebug}"
    ;;
  harmonyos)
    nsh --version | grep -F '0.10.0' >/dev/null || { echo "Expected NSH 0.10.0" >&2; exit 2; }
    project=.nsh/out-im-harmonyos
    nsh package . --target harmonyos --out "$project" "$@"
    node push/harmonyos/install.mjs "$project"
    cd "$project"
    hvigorw --mode module -p product=default -p module=entry@default -p buildMode=release assembleHap
    ;;
  *) echo "Unknown platform" >&2; exit 2 ;;
esac
