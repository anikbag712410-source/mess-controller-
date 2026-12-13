#!/usr/bin/env bash
set -euo pipefail

MODE="${1:-debug}"

if ! command -v java >/dev/null 2>&1; then
  echo "Error: Java (JDK 21) is required to compile the Android APK."
  echo "Install JDK 21 and Android Studio (or Android SDK command-line tools), then re-run."
  exit 1
fi

JAVA_MAJOR="$(java -version 2>&1 | awk -F'[\".]' '/version/ {print ($2 == "1" ? $3 : $2); exit}')"
if [ -n "${JAVA_MAJOR}" ] && [ "${JAVA_MAJOR}" -lt 21 ]; then
  echo "Error: Detected Java ${JAVA_MAJOR}, but Capacitor 7 Android Gradle requires JDK 21."
  echo "Set JAVA_HOME to JDK 21 and re-run."
  exit 1
fi

# Auto-detect Android SDK location if ANDROID_HOME is not exported
if [ -z "${ANDROID_HOME:-}" ] && [ -z "${ANDROID_SDK_ROOT:-}" ]; then
  for CANDIDATE in \
    "$HOME/Android/Sdk" \
    "$HOME/Library/Android/sdk" \
    "/usr/local/share/android-sdk" \
    "/opt/android-sdk"; do
    if [ -d "$CANDIDATE" ]; then
      export ANDROID_HOME="$CANDIDATE"
      export ANDROID_SDK_ROOT="$CANDIDATE"
      break
    fi
  done
fi

if [ ! -f "android/local.properties" ] && [ -n "${ANDROID_HOME:-}" ]; then
  printf 'sdk.dir=%s\n' "$ANDROID_HOME" > android/local.properties
fi

if [ ! -f "android/local.properties" ] && [ -z "${ANDROID_HOME:-}" ]; then
  echo "Error: Android SDK not found. Set ANDROID_HOME or create android/local.properties with sdk.dir=/path/to/Android/Sdk."
  exit 1
fi

npm run cap:sync

cd android
chmod +x ./gradlew

if [ "$MODE" = "release" ]; then
  ./gradlew assembleRelease
  echo "Signed release APK ready: android/app/build/outputs/apk/release/app-release.apk"
else
  ./gradlew assembleDebug
  echo "Signed debug APK ready: android/app/build/outputs/apk/debug/app-debug.apk"
fi
