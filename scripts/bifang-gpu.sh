#!/usr/bin/env bash
# Build an isolated NSH preview without changing the installed NSH distribution.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
app="$root/src/apps/mobile/ai-messenger"
preview="$app/ext/bifang-world"
sdk="$app/.nsh/gpu-sdk"
rev=a789b1e7f12cbbe99585fb7f2351af4b8bd5b920
action=${1:-check}
if [[ $# -gt 0 ]]; then shift; fi
case "$action" in
    ios|android|check|test|assets|review|review-app|app-ios|app-android|app-build) ;;
    *) echo "usage: $0 [ios|android|check|test|assets|review|review-app|app-ios|app-android|app-build] [nsh run options]" >&2; exit 2 ;;
esac

export RUSTUP_TOOLCHAIN="${RUSTUP_TOOLCHAIN:-stable}"
export PATH="$(dirname "$(rustup which cargo)"):$PATH"
export CARGO_PROFILE_DEV_DEBUG=0
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-4}"
if [[ $(uname -s) == Darwin ]]; then
    if [[ -z ${DEVELOPER_DIR:-} ]] && ! xcrun --sdk iphonesimulator --show-sdk-path >/dev/null 2>&1; then
        for bundle in "$HOME"/Applications/Xcode*/Xcode.app "$HOME"/Applications/Xcode*.app; do
            if [[ -d "$bundle" ]]; then export DEVELOPER_DIR="$bundle/Contents/Developer"; break; fi
        done
    fi
    export DYLD_FALLBACK_LIBRARY_PATH="$(rustc --print sysroot)/lib:${DYLD_FALLBACK_LIBRARY_PATH:-/usr/local/lib:/usr/lib}"
fi

# Use the Android GPU-view implementation and GpuWaker from one source tree.
# Building only the CLI from that revision still leaves registry dependencies
# on the older Android renderer. native/Cargo.toml points into this snapshot.
mkdir -p "$app/.nsh" "$preview/.nsh"
if [[ ! -d "$sdk" ]]; then
    source_repo=${NSH_SOURCE:-"$(dirname "$root")/nsh"}
    if ! git -C "$source_repo" cat-file -e "$rev^{commit}" 2>/dev/null; then
        source_repo="$app/.nsh/gpu-source.git"
        git init --bare --quiet "$source_repo"
        git -C "$source_repo" fetch --depth=1 https://github.com/longbridge/nsh.git "$rev"
    fi
    snapshot=$(mktemp -d "$app/.nsh/sdk.XXXXXX")
    git -C "$source_repo" archive "$rev" | tar -x -C "$snapshot"
    echo "$rev" > "$snapshot/.bifang-version"
    mv "$snapshot" "$sdk"
fi
if [[ $(cat "$sdk/.bifang-version" 2>/dev/null || true) != "$rev" ]]; then
    echo "Unexpected NSH source at $sdk. Move it aside before preparing $rev." >&2
    exit 1
fi

# Keep the fix local and idempotent. Reject a mismatched checkout instead
# of patching the registry or a developer's working copy.
fix="$root/scripts/nsh-android-gpu.patch"
if ! git -C "$sdk" apply --no-index --reverse --check "$fix" 2>/dev/null; then
    git -C "$sdk" apply --no-index "$fix"
fi

cd "$preview"
assets=native/src/baked
exporter="$root/scripts/bifang-metal/assets.mjs"
if [[ "$action" == assets || ! -s "$assets/life.json" || ! -s "$assets/textures.rs" || "$exporter" -nt "$assets/textures.rs" ]] ||
   [[ -n $(find "$app/world-scene" "$app/domain/appearance.ts" -name '*.ts' -newer "$assets/textures.rs" -print -quit) ]]; then
    node "$exporter" "$assets" --wgpu
fi
if [[ "$action" == assets ]]; then exit 0; fi
if [[ "$action" == test ]]; then
    cd native
    exec cargo test --locked -- --include-ignored
fi

cli="$sdk/target/debug/nsh"
if [[ ! -x "$cli" ]]; then
    (cd "$sdk" && CARGO_TARGET_DIR="$sdk/target" cargo build --locked -p nsh-cli)
fi
export CARGO_TARGET_DIR="$preview/.nsh/target"
# Keep the regular app buildable with the distributed NSH SDK. The GPU
# profile has a separate app id, manifest and cache. Copy only product sources,
# leaving Rust sources in place so their relative dependencies still resolve.
if [[ "$action" == app-* ]]; then
    node "$root/scripts/build-world-scene.mjs"
    profile="$app/.nsh/gpu-app"
    if [[ "$action" == app-android ]]; then profile="$profile-android"; fi
    mkdir -p "$profile/ext/bifang-world" "$profile/.cargo"
    cp "$preview/.cargo/config.toml" "$profile/.cargo/"
    cd "$app"
    cp App.tsx AppShell.tsx Screen.tsx navigation.ts store.ts tsconfig.json nsh.lock "$profile/"
    for dir in assets components domain fixtures runtime screens theme ui world; do
        rsync -a --delete "$dir/" "$profile/$dir/"
    done
    cp "$preview/Cabin.tsx" "$profile/ext/bifang-world/"
    if [[ ! -e "$profile/ext/bifang-native" ]]; then
        ln -s "$app/ext/bifang-native" "$profile/ext/bifang-native"
    fi
    node -e 'const manifest = require("./nsh.json");
        manifest.id += ".gpu";
        manifest.rust = "../../ext/bifang-world/native";
        console.log(JSON.stringify(manifest, null, 2))' > "$profile/nsh.json"
    cd "$profile"
    echo 'export const nativeCabinEnabled: boolean = true;' > world/nativeCabin.ts
    action=${action#app-}
fi
case "$action" in
    build)
        "$cli" check .
        "$cli" build
        "$root/node_modules/.bin/tsc" -p .
        ;;
    check)
        "$cli" check .
        "$cli" build
        "$root/node_modules/.bin/tsc" -p .
        (cd native && unset CARGO_TARGET_DIR && cargo test --locked)
        ;;
    review|review-app)
        if [[ "$action" == review && ${1:-} == android ]]; then
            export PATH="${ANDROID_HOME:-$HOME/Library/Android/sdk}/platform-tools:$PATH"
            exec node "$root/scripts/review-bifang-android.mjs"
        fi
        # Attach sends input to an existing process. Avoid relinking a second
        # Rust test host just to run the JS driving those inputs.
        port=${1:?supply the NSH development port}
        [[ $port =~ ^[0-9]+$ ]] || exit 2
        client="$preview/.nsh/review-$port"
        mkdir -p "$client/.nsh/review"
        if [[ "$action" == review-app ]]; then
            cp World.ios.test.tsx "$client/"
            echo 'import { mount, View } from "nsh"; mount(() => <View/>);' > "$client/App.tsx"
            node -e 'const {name,id} = require(process.argv[1]); console.log(JSON.stringify({name,id}))' "$app/.nsh/gpu-app/nsh.json" > "$client/nsh.json"
            cd "$client"
            exec "$cli" test World.ios.test.tsx --attach="$port"
        fi
        cp Preview.test.tsx App.tsx Cabin.tsx "$client/"
        node -e 'const {name,id} = require("./nsh.json"); console.log(JSON.stringify({name,id}))' > "$client/nsh.json"
        cd "$client"
        "$cli" test Preview.test.tsx --attach="$port"
        echo "Screenshots in $client/.nsh/review"
        ;;
    ios)
        exec "$cli" run --target ios "$@"
        ;;
    android)
        export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
        if [[ -z ${JAVA_HOME:-} && -d "/Applications/Android Studio.app/Contents/jbr/Contents/Home" ]]; then
            export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
        fi
        if [[ -n ${JAVA_HOME:-} ]]; then export PATH="$JAVA_HOME/bin:$PATH"; fi
        export CARGO_TARGET_DIR="$preview/.nsh/android-target"
        # The app builds its own libnsh.so. Supply just the matching Java
        # runtime and ABI directories so xtask needn't build three unused
        # standalone Rust libraries first. See nsh-cli/src/rust_app.rs.
        export NSH_RUNTIME="$preview/.nsh/runtime"
        runtime="$NSH_RUNTIME/android/dev"
        sources="$sdk/crates/nsh-platform-android/java"
        jar="$ANDROID_HOME/platforms/android-35/android.jar"
        d8="${ANDROID_BUILD_TOOLS:-$ANDROID_HOME/build-tools/36.0.0}/d8"
        mkdir -p "$runtime/lib/"{arm64-v8a,armeabi-v7a,x86_64}
        if [[ ! -f "$runtime/classes.dex" || "$sdk/.bifang-version" -nt "$runtime/classes.dex" ]] ||
           [[ -n $(find "$sources" -name '*.java' -newer "$runtime/classes.dex" -print -quit) ]]; then
            tmp=$(mktemp -d "$preview/.nsh/android-java.XXXXXX")
            mkdir -p "$tmp/classes"
            find "$sources" -name '*.java' -print0 |
                xargs -0 javac --release 17 -encoding UTF-8 -classpath "$jar" -d "$tmp/classes"
            jar cf "$tmp/classes.jar" -C "$tmp/classes" .
            "$d8" --min-api 26 --lib "$jar" --output "$tmp" "$tmp/classes.jar"
            mv "$tmp/classes.dex" "$runtime/classes.dex"
        fi
        exec "$cli" run --target android "$@"
        ;;
esac
