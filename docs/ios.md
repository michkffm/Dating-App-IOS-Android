# HeartPulse im iOS-Simulator / HeartPulse in the iOS Simulator

<a id="ios-simulator"></a>
## Deutsch

Voraussetzungen: macOS, die vollständige Xcode-App mit installierter iOS-Simulatorlaufzeit, Node.js 24 und CocoaPods. Öffnen Sie zuerst einen **iPhone-Simulator**, nicht ein angeschlossenes iPhone.

Im Repository-Hauptordner:

```sh
cd DatingApp
npm ci
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun simctl list devices booted
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer \
  npm run ios:simulator:demo -- "SIMULATOR-UUID"
```

Ersetzen Sie `SIMULATOR-UUID` durch die angezeigte ID des gestarteten iPhone-Simulators. Der Demo-Befehl prüft diese ID vor dem Build, übergibt nur diese ID an Expo und deaktiviert die Live-API-Konfiguration aus der Shell oder aus Expos .env-Dateien. Er erstellt eine Release-App mit eingebettetem JavaScript, ohne Metro-Server. Die App ist nicht für den App Store bestimmt. Mit `--no-install` überspringt Expo die Installation von Abhängigkeiten. Die Abhängigkeiten müssen bereits vorliegen. Das allein garantiert keinen netzwerkfreien nativen Build.

Der bisherige Befehl `npm run ios:simulator -- --device "<Simulator-ID>"` bleibt für bewusst konfigurierte Builds erhalten. Nur dafür können Sie die Live-Optionen in der nicht eingecheckten `DatingApp/.env.local` setzen. Testen Sie die lokale Demo mit dem eigenen Demo-Befehl.

Für den Start über die Xcode-Oberfläche öffnen Sie danach `DatingApp/ios/HeartPulse.xcworkspace`, wählen den iPhone-Simulator und verwenden unter **Product → Scheme → Edit Scheme → Run** die Build-Konfiguration **Release**. Für **Debug** starten Sie zuvor Metro mit `npx expo start --localhost` aus `DatingApp`. Andernfalls kann die App das JavaScript-Bundle nicht laden.

<a id="ios-simulator-en"></a>
## English

Requirements: macOS, the full Xcode app with an installed iOS Simulator runtime, Node.js 24, and CocoaPods. Open an **iPhone simulator**, not an attached iPhone.

From the repository root:

```sh
cd DatingApp
npm ci
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun simctl list devices booted
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer \
  npm run ios:simulator:demo -- "SIMULATOR-UUID"
```

Replace `SIMULATOR-UUID` with the ID shown for the booted iPhone simulator. The demo command checks that ID before building, passes only that ID to Expo, and disables live API configuration from the shell or Expo's .env files. It produces a Release app with bundled JavaScript and no Metro server. This is not an App Store build. The demo command passes `--no-install` to skip Expo dependency installation. Prepare dependencies beforehand; this flag does not guarantee that the native build runs without network access.

The existing `npm run ios:simulator -- --device "<simulator ID>"` command remains available for explicitly configured builds. Use the untracked `DatingApp/.env.local` for live options only with that command. Use the dedicated demo command to test the local experience.

To run from the Xcode UI, open `DatingApp/ios/HeartPulse.xcworkspace`, select the iPhone simulator, and set **Product → Scheme → Edit Scheme → Run** to **Release**. To use **Debug**, start Metro first with `npx expo start --localhost` from `DatingApp`, or the app cannot load its JavaScript bundle.
