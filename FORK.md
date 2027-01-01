# MOVA 50 DE SBMOD

Fork von [Valetudo](https://github.com/Hypfer/Valetudo) mit zusätzlichen Funktionen für den MOVA V50 Ultra Complete und übersetzter Oberfläche. Alle Erweiterungen stehen in der [README](README.de.md), die Quellen in [CONTRIBUTORS.md](CONTRIBUTORS.md).

## Branches

| Branch | Inhalt |
| --- | --- |
| `dev` | Unverändertes Original, immer genau auf dem Stand eines Valetudo-Releases. Basis aller Funktionen, hier niemals eigene Commits ablegen |
| `main` | `dev` + alle Funktionen. Daraus entstehen die Releases |
| `feature/dreame-cleanup-runner` | Gemeinsame Grundlage: eine Reinigung in mehrere Durchläufe aufteilen |
| `feature/dreame-detergent-tanks` | Reinigertank nach Bodenmaterial, Tanks in der Stationsansicht (enthält die Grundlage) |
| `feature/dreame-room-settings` | Eigene Einstellungen je Raum, erst saugen, dann wischen, einmalige Einstellungen der Startseite (enthält die Grundlage) |
| `feature/dreame-more-quirks` | Weitere Zusatzoptionen |
| `feature/dreame-cleanup-progress` | Fortschritt der Reinigung und Mopptrocknung |
| `feature/map-drag-fix` | Korrektur beim Ziehen über eine andere Linie (Euclido) |
| `feature/map-rotation` | Karte drehen (Euclido) |
| `feature/map-keyboard` | Zonen und Wände mit der Tastatur bearbeiten, Rückgängig (Euclido, enthält `feature/map-rotation`) |
| `feature/map-hide-specks` | Flecken außerhalb der Räume ausblenden (Euclido) |
| `feature/mqtt-dock-buttons` | Tasten für Moppwäsche und Trocknung (Chorty) |
| `feature/mqtt-refresh-guard` | MQTT-Aktualisierungen überlappen sich nicht mehr (Chorty) |
| `feature/voice-assistant` | Sprachassistent für Home Assistant mit Aktivierungswort auf dem Roboter |
| `feature/collapsible-menu` | „Misc“ und „Links“ im Menü einklappen |
| `feature/i18n` | Übersetzbare Oberfläche mit Deutsch, Französisch, Italienisch und Schwedisch, siehe [util/i18n](util/i18n/README.md) |
| `fork/updater-and-releases` | Updater für diesen Fork, automatische Releases und Abgleich mit dem Original |

### Einzelne Funktionen übernehmen

Jeder `feature/`-Branch baut nur auf `dev` auf und kann ohne die anderen übernommen werden:

```
git fetch https://github.com/<Benutzer>/Valetudo.git dev feature/dreame-more-quirks
git log --oneline dev..feature/dreame-more-quirks
git cherry-pick dev..feature/dreame-more-quirks
```

### Neue Funktion hinzufügen

```
git checkout -b feature/neue-funktion dev
# ändern und committen
git checkout main
git merge --no-ff feature/neue-funktion
git push origin feature/neue-funktion main
```

## Versionen

Version des Originals + fortlaufende Nummer, zum Beispiel `2026.12.0-DESB01`. Mit jeder neuen Valetudo-Version beginnt sie wieder bei 01.

## Automatik

**Fork: Release** baut bei jedem Push auf `main` ein Release mit allen Programmdateien. Schlägt eine Prüfung fehl, gibt es kein Release.
Nach der Übernahme einer neuen Valetudo-Version entstehen zunächst nur Entwürfe. Erst wenn einer davon veröffentlicht wurde, bietet der Updater die neue Version an.

**Fork: Sync with Valetudo** sucht täglich nach einem neuen Valetudo-Release.

| Fall | Ergebnis |
| --- | --- |
| Keine Konflikte, alle Prüfungen bestanden | `dev` und `main` werden aktualisiert, ein Release-Entwurf wird gebaut |
| Konflikt nur in `package-lock.json` | Wird automatisch gelöst |
| Andere Konflikte oder fehlgeschlagene Prüfungen | `main` bleibt unverändert, ein Pull Request wird geöffnet und GitHub schickt eine Mail |

### Einmalige Einrichtung

1. **Settings → General → Default branch:** `main` auswählen. Zeitgesteuerte Workflows laufen nur vom Standard-Branch
2. **Actions:** Workflows für den Fork einschalten, danach links „Fork: Sync with Valetudo“ auswählen und auch diesen einschalten
3. **Settings → Actions → General → Workflow permissions:** „Allow GitHub Actions to create and approve pull requests“ einschalten
4. **Zugriffstoken `SYNC_TOKEN`:** Manche Valetudo-Versionen ändern Dateien in `.github/workflows`. Das darf das Standard-Token von GitHub nicht.
   Unter [Personal access tokens](https://github.com/settings/personal-access-tokens/new) ein Token nur für dieses Repository anlegen, mit
   *Contents*, *Pull requests* und *Workflows* jeweils auf „Read and write“, und unter
   **Settings → Secrets and variables → Actions** als `SYNC_TOKEN` speichern

## Updater

Unter Optionen → Valetudo-Optionen → Update-Kanal:

- **MOVA 50 DE SBMOD** (Standard): das neueste veröffentlichte Release dieses Forks. Über „Version auswählen“ im Updater geht auch ein älteres,
  zur Auswahl stehen die letzten 30 Releases
- **Main (Original)**: das unveränderte Valetudo. Nach der Auswahl unter „Updater“ nach Updates suchen und installieren.
  Die Konfiguration bleibt gültig, die zusätzlichen Funktionen fehlen dann. Zurück geht es nur von Hand, da das Original diesen Fork nicht kennt
- **Eigene Adresse**: die Releases eines anderen Forks. Die Adresse steht darunter im Feld „Update-Adresse“, möglich sind:
  - ein Repository auf GitHub, zum Beispiel `besitzer/Valetudo` oder `https://github.com/besitzer/Valetudo`. Vorabversionen gibt es nur über „Version auswählen“
  - die URL eines Ordners, in dem `valetudo_release_manifest.json` und die Programmdateien wie `valetudo-aarch64` liegen.
    Die Manifestdatei erzeugt `npm run build_release_manifest`. Unverschlüsselt (`http://`) geht das nur im lokalen Netzwerk

Nach dem Wechsel zu einem anderen Fork gilt dessen Updater. Kennt er keine eigene Adresse, geht es nur von Hand zurück.

### Prüfung vor dem Installieren

In allen Kanälen wird die heruntergeladene Datei geprüft und bei einem Fehler gelöscht, bevor sie sich installieren lässt:

1. Die SHA256-Prüfsumme stimmt mit der aus dem Release überein
2. Die Datei ist ein Programm für den Prozessor des Roboters
3. Sie ist Valetudo und enthält die Unterstützung für diesen Roboter

Die Datei wird dabei nicht ausgeführt. Ob ihr Inhalt vertrauenswürdig ist, kann die Prüfung nicht feststellen.
