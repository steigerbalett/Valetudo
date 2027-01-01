**Deutsch** | [English](README.md)

# Valetudo für den MOVA V50 Ultra Complete

> [!IMPORTANT]
> **Dieser Fork ist für den MOVA V50 Ultra Complete erstellt** (`mova.vacuum.r2582h`).
> Er basiert auf [Valetudo](https://github.com/Hypfer/Valetudo) von Sören Beye (Hypfer), ist aber kein offizieller Teil davon.
> Bitte frage bei Problemen mit diesem Fork nicht im Original nach Hilfe.

## Erweiterungen und Änderungen gegenüber dem Original

### Reinigung

- **Reiniger nach Bodenmaterial:** Für Holz, Fliesen und alle übrigen Böden lässt sich festlegen, aus welchem der beiden Tanks der Reiniger kommt, oder dass keiner benutzt wird. Räume mit unterschiedlichem Reiniger werden nacheinander in mehreren Durchläufen gereinigt. Die Dosiermenge gibt die Firmware fest vor, sie lässt sich nicht einstellen
- **Beide Reinigertanks in der Stationsansicht:** zeigt, welcher Tank gerade eingeschaltet ist
- **Raumeinstellungen:** Modus, Saugstärke, Wassermenge und Anzahl der Durchgänge für jeden Raum
- **Erst saugen, dann wischen:** auch für einzelne Räume
- **Einmalige Einstellungen:** Die Werte der Startseite können für die nächste Reinigung Vorrang vor den Raumeinstellungen haben, zum Beispiel um die Küche nur zu wischen
- **Fortschritt der Reinigung und Restzeit der Mopptrocknung** in den Statistiken und über MQTT
- **Weitere Zusatzoptionen,** soweit die Firmware sie unterstützt: Mopptemperatur, Häufigkeit unter niedrigen Möbeln, Verhalten bei „Nicht stören“ (nicht fortsetzen, nicht absaugen, leiser), Haare komprimieren, Moppwäsche nach Verschmutzung, UV-Licht, Flecken, grober Schmutz und Tierbereiche

### Karte

- **Karte drehen** in 90°-Schritten, gilt für alle Geräte
- **Flecken außerhalb der Räume ausblenden,** die durch Fenster und Spiegelungen entstehen
- **Zonen und Wände mit der Tastatur bearbeiten,** dazu „Rückgängig“

  | Taste | Wirkung |
  | --- | --- |
  | Entf oder Rücktaste | Auswahl löschen |
  | Pfeiltasten | Um einen Kartenpunkt verschieben, mit Umschalt um zehn |
  | Tab, Umschalt+Tab | Nächste oder vorherige Zone oder Wand auswählen |
  | Esc | Auswahl aufheben |
  | Strg+Z | Letzte Änderung zurücknehmen, in den Editoren für Sperren und Anmerkungen |

- **Korrektur:** Beim Ziehen über eine andere Linie wird nicht mehr die falsche verschoben

### Home Assistant und MQTT

- **Tasten für Moppwäsche und Mopptrocknung,** jeweils zum Starten und Stoppen
- **Sprachassistent:** Der Roboter hört auf ein Aktivierungswort und antwortet über Home Assistant, wie ein Echo. Ab Werk ausgeschaltet, siehe [Sprachassistent einrichten](#sprachassistent-einrichten)
- **MQTT-Aktualisierungen überlappen sich nicht mehr,** wenn der Roboter langsam antwortet

### Oberfläche und Updates

- **Übersetzte Oberfläche** in Deutsch, Französisch, Italienisch und Schwedisch. Weitere Sprachen sind einfache JSON-Dateien, siehe [util/i18n](util/i18n/README.md)
- **Menü aufgeräumt:** Die Bereiche „Sonstiges“ und „Links“ lassen sich einklappen. Der Browser merkt sich das
- **Eigener Update-Kanal** „MOVA 50 DE SBMOD“, umschaltbar auf „Main (Original)“. Mit **Version auswählen** lädt der Updater auch ein älteres Release dieses Forks
- **Eigene Update-Adresse:** Der Kanal „Eigene Adresse“ lädt die Releases eines beliebigen anderen Forks auf GitHub oder die Dateien aus einem Ordner auf dem eigenen Webserver, siehe [FORK.md](FORK.md)
- **Prüfung vor dem Installieren:** Ein Update lässt sich nur installieren, wenn die Prüfsumme stimmt, die Datei Valetudo für den richtigen Prozessor ist und sie diesen Roboter unterstützt. Vor Schadsoftware schützt das nicht, also nur Quellen nutzen, denen man vertraut
- **Automatische Releases** und täglicher Abgleich mit neuen Valetudo-Versionen

Branches, Versionen und Automatik sind in [FORK.md](FORK.md) beschrieben.

Einige Funktionen stammen aus anderen Forks. Von wem sie sind und die Original-Commits stehen in [CONTRIBUTORS.md](CONTRIBUTORS.md).

## Sprachassistent einrichten

Der V50 hat drei Mikrofone und einen Lautsprecher. Damit wird er zum Sprachassistenten für Home Assistant.
Das Aktivierungswort erkennt der Roboter selbst. Erst danach geht Ton an Home Assistant, das auch die Antwort spricht.

> [!NOTE]
> Geprüft ist das mit echtem Home Assistant (2026.2.3 und 2026.12.3, auch über https) und einem simulierten Roboter. Auf dem V50 bestätigt sind bisher nur die Mikrofone.

Voraussetzung ist ein [Sprachassistent in Home Assistant](https://www.home-assistant.io/voice_control/) mit Spracherkennung und Sprachausgabe.

1. In Valetudo **Optionen → Verbindungen → Sprachassistent** öffnen, **Sprachassistent eingeschaltet** anhaken und speichern
2. **Lautsprecher testen** drücken. Es sollten vier Töne zu hören sein. Beim Sprechen schlägt der Mikrofonpegel aus
3. „Okay Nabu“ sagen. Unter **Zuletzt erkannt** erscheinen Wort und Uhrzeit, das geht schon ohne Home Assistant
4. In Home Assistant unter **Einstellungen → Geräte & Dienste** das gefundene ESPHome-Gerät hinzufügen. Wird nichts gefunden, die Integration **ESPHome** mit der IP-Adresse des Roboters und Port `6053` hinzufügen

**Schlüssel:** Die Verbindung ist verschlüsselt. Den Schlüssel legt Home Assistant beim ersten Verbinden selbst fest, danach nimmt der Roboter nur noch ihn an.
Füge den Roboter deshalb gleich nach dem Einschalten hinzu. Fragt Home Assistant trotzdem nach einem Schlüssel, steht er in Valetudo auf derselben Seite. Dort lässt er sich auch vergessen, etwa nach einem Umzug von Home Assistant.

**Home Assistant mit https:** Ein eigenes Zertifikat funktioniert, der Roboter prüft es nicht. Unter **Einstellungen → System → Netzwerk** muss als URL ein Name eingetragen sein, zum Beispiel `https://homeassistant.local:8123`. Eine IP-Adresse lässt Home Assistant bei https nicht gelten, dann fehlt der Assistent am Gerät. Kennt der Roboter den Namen nicht, nimmt er die Adresse, von der Home Assistant verbunden ist.

Auf der Seite des Geräts in Home Assistant gibt es dann:

| Einstellung | Wirkung |
| --- | --- |
| Aktivierungswort, Aktivierungswort 2 | „Okay Nabu“, „Hey Jarvis“, „Hey Mycroft“ oder „Alexa“. Zwei Wörter können gleichzeitig aktiv sein |
| Assistent, Assistent 2 | Welcher Assistent auf welches Wort antwortet |
| Mute microphone | Schaltet die Mikrofone des Roboters stumm |
| Media player | Lautstärke, Ansagen und Musik |

- **Eigene Aktivierungswörter** im Format [microWakeWord](https://github.com/kahrendt/microWakeWord) gehören in den Ordner `custom_wake_words` neben der `configuration.yaml`, jeweils als `.json` und `.tflite`. Nach einem Neustart von Home Assistant stehen sie zur Auswahl
- **Antworten, Ansagen und Timer abbrechen:** „Stop“ sagen. Solange der Roboter selbst laut spricht, versteht er das nicht immer
- **Während der Fahrt** hört der Roboter nicht zu, weil er dann zu laut ist. Das lässt sich umstellen
- **Ausgeschaltet** sind auch die Mikrofone aus, und es läuft nichts zusätzlich

## Deutsches Sprachpaket einspielen

Damit spricht der Roboter Deutsch. Mit der Sprache der Weboberfläche hat das nichts zu tun.
Die Firmware erreicht den Server des Herstellers meist nicht, deshalb stellt der PC die Datei mit [valetudo-helper-httpbridge](https://github.com/Hypfer/valetudo-helper-httpbridge) bereit.

**Welcher PC?** [Windows](#anleitung-für-windows) | [Linux](#anleitung-für-linux). Jede Anleitung ist für sich vollständig.

> [!NOTE]
> Der Ablauf ist bisher nur mit einem simulierten Roboter geprüft, noch nicht auf einem V50 bestätigt.

- Der PC ist im selben Netzwerk wie der Roboter, und der Roboter steht in der Station
- `ROBOTER-IP` und `PC-IP` ersetzt du durch die echten Adressen, `v50_key` durch deinen SSH-Schlüssel

### Anleitung für Windows

Alle Befehle gehören in eine normale PowerShell, wenn nichts anderes dabeisteht.

#### 1. Modell prüfen

```powershell
ssh -i v50_key root@ROBOTER-IP "grep model /data/config/miio/device.conf"
```

Die Ausgabe muss `model=mova.vacuum.r2582h` sein. Sonst zuerst [Anderes Modell](#anderes-modell) lesen.

#### 2. Dateien laden

```powershell
mkdir C:\v50-sprache\www
cd C:\v50-sprache
curl.exe -fLO https://github.com/Hypfer/valetudo-helper-httpbridge/releases/download/2023.08.0/valetudo-helper-httpbridge.exe
curl.exe -fL -o www\v50-de.tar.gz https://oss.iot.dreame.life/dreame-product/resources/7d66da402ed564234b3dae25a575835b
(Get-FileHash .\www\v50-de.tar.gz -Algorithm MD5).Hash.ToLower()
```

Der letzte Befehl muss `7d66da402ed564234b3dae25a575835b` ausgeben.

#### 3. Firewall öffnen

In einer PowerShell **als Administrator**:

```powershell
New-NetFirewallRule -DisplayName "V50 Sprachpaket" -Direction Inbound -Protocol TCP -LocalPort 1337 -RemoteAddress LocalSubnet -Action Allow
```

#### 4. Datei bereitstellen

```powershell
cd C:\v50-sprache
.\valetudo-helper-httpbridge.exe -p 1337
```

Das Programm zeigt Adressen wie `http://192.168.1.50:1337/` an. Das ist deine `PC-IP`. Lass das Fenster offen.

Öffne die Adresse zum Test auf dem Smartphone im selben WLAN. Dort muss `v50-de.tar.gz` aufgelistet sein.

#### 5. In Valetudo installieren

Öffne `http://ROBOTER-IP` und gehe zu **Roboteroptionen → Sonstiges → Systemoptionen → Sprachpakete**:

| Feld | Wert |
| --- | --- |
| URL | `http://PC-IP:1337/v50-de.tar.gz` |
| Sprachcode | `DE` |
| Hash | `7d66da402ed564234b3dae25a575835b` |

Klicke auf **Sprachpaket installieren** und lade die Seite nach kurzer Zeit neu. Mit **Roboter suchen** hörst du, ob der Roboter Deutsch spricht. Ein Neustart ist nicht nötig.

#### 6. Aufräumen

Beende das Programm mit Strg+C. Solange es läuft, kann jeder im Netzwerk Dateien auf den PC hochladen.

Entferne dann in der PowerShell **als Administrator** die Firewallregel:

```powershell
Remove-NetFirewallRule -DisplayName "V50 Sprachpaket"
```

### Anleitung für Linux

Die Befehle sind für Debian und Ubuntu auf einem PC mit Intel- oder AMD-Prozessor.

#### 1. Modell prüfen

```bash
ssh -i v50_key root@ROBOTER-IP "grep model /data/config/miio/device.conf"
```

Die Ausgabe muss `model=mova.vacuum.r2582h` sein. Sonst zuerst [Anderes Modell](#anderes-modell) lesen.

#### 2. Dateien laden

```bash
sudo apt install -y curl
mkdir -p ~/v50-sprache/www
cd ~/v50-sprache
curl -fLO https://github.com/Hypfer/valetudo-helper-httpbridge/releases/download/2023.08.0/valetudo-helper-httpbridge-amd64
chmod +x valetudo-helper-httpbridge-amd64
curl -fL -o www/v50-de.tar.gz https://oss.iot.dreame.life/dreame-product/resources/7d66da402ed564234b3dae25a575835b
md5sum www/v50-de.tar.gz
```

Der letzte Befehl muss `7d66da402ed564234b3dae25a575835b` ausgeben.

#### 3. Datei bereitstellen

```bash
cd ~/v50-sprache
./valetudo-helper-httpbridge-amd64 -p 1337
```

Das Programm zeigt Adressen wie `http://192.168.1.50:1337/` an. Das ist deine `PC-IP`. Lass das Fenster offen.

Öffne die Adresse zum Test auf dem Smartphone im selben WLAN. Dort muss `v50-de.tar.gz` aufgelistet sein.

#### 4. In Valetudo installieren

Öffne `http://ROBOTER-IP` und gehe zu **Roboteroptionen → Sonstiges → Systemoptionen → Sprachpakete**:

| Feld | Wert |
| --- | --- |
| URL | `http://PC-IP:1337/v50-de.tar.gz` |
| Sprachcode | `DE` |
| Hash | `7d66da402ed564234b3dae25a575835b` |

Klicke auf **Sprachpaket installieren** und lade die Seite nach kurzer Zeit neu. Mit **Roboter suchen** hörst du, ob der Roboter Deutsch spricht. Ein Neustart ist nicht nötig.

#### 5. Aufräumen

Beende das Programm mit Strg+C. Solange es läuft, kann jeder im Netzwerk Dateien auf den PC hochladen.

### Anderes Modell

Adresse und Prüfsumme hängen vom Modell ab, in den Anleitungen stehen sie für den `r2582h`.
Bei einem anderen Modell ersetzt du die Adresse in Schritt 2 und die Prüfsumme in Schritt 2 und im Feld **Hash**.

| Modell | Prüfsumme (MD5) des deutschen Pakets |
| --- | --- |
| `mova.vacuum.r2582h` | `7d66da402ed564234b3dae25a575835b` |
| `mova.vacuum.r2525h` | `7094a1b8d913659d73d6482c540ad305` |

Für alle anderen stehen sie in `https://awsde0.fds.api.xiaomi.com/dreame-product/MODELL/voices/soundpackage.json` beim Eintrag `"id":"DE"`.

### Falls etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Port 1337 ist belegt | Mit `-p 8080` starten und den Port auch in Firewallregel und URL ändern |
| Seite öffnet sich auf dem Smartphone nicht | `PC-IP` und (unter Windows) die Firewallregel prüfen, nicht das Gast-WLAN benutzen |
| `v50-de.tar.gz` wird nicht aufgelistet | Die Datei muss im Ordner `www` liegen und das Programm aus dem Ordner darüber gestartet werden |
| „Sprachpaket konnte nicht installiert werden“ | URL im Browser öffnen und die Prüfsumme noch einmal vergleichen |
| Der Roboter spricht weiter Englisch | Sprachcode `VA` statt `DE` verwenden |
| Zurück zu Englisch | Sprachcode `EN` verwenden, URL und Hash ausgefüllt lassen |

---

# README des Originals

<div align="center">
    <img src="https://github.com/Hypfer/Valetudo/blob/master/assets/logo/valetudo_logo_with_name.svg" width="800" alt="valetudo">
    <p align="center"><h2>Befreie deinen Saugroboter aus der Cloud</h2></p>
</div>

*Übersetzung der [englischen README](README.md#readme-of-the-original) des Originals. „Ich“ ist dort der Entwickler von Valetudo. Im Zweifel gilt das Original.*

Valetudo ersetzt bei Saugrobotern die Cloud und ermöglicht einen rein lokalen Betrieb. Es ist keine eigene Firmware.<br/>
Dieses Bild zeigt das Funktionsprinzip:

[<img src="https://github.com/Hypfer/valetudo/raw/master/docs/pages/general/img/operation_principle.png" height=450>](https://github.com/Hypfer/valetudo/raw/master/docs/pages/general/img/operation_principle.png)

Man kann es sich, um einen Nutzer zu zitieren, als „Gehirnparasiten“ für die Firmware des Herstellers vorstellen.

Das hat Vor- und Nachteile. Der größte Vorteil ist, dass wir von den Hunderttausenden Stunden Forschung und Entwicklung profitieren,
die die Hersteller in ihre Firmware gesteckt haben, aber ohne Cloud und ohne Kontozwang.

So schützt es deine Daten, weil es vollständig lokal arbeitet und sie mit niemandem teilt. Es erspart dir Werbung in der App, Zusatzverkäufe, plötzliche Abos
und all die anderen netten Methoden, mit denen Produkte nachträglich verschlechtert werden.

Valetudo soll eine allgemeine Abstraktion sein und bietet eine responsive Weboberfläche, mit der sich der Roboter steuern lässt.
Sie funktioniert auf Smartphones, Tablets und am PC.

Für die Anbindung an andere Systeme gibt es eine REST-Schnittstelle, deren Dokumentation als Swagger UI eingebaut ist.
Außerdem lässt es sich über MQTT in Home Assistant und andere Smart-Home-Systeme einbinden.

Als allgemeine Abstraktion wird Valetudo die Apps der Hersteller nicht mit allen Funktionen nachbauen, denn damit würde es auch
deren gesamte technische Altlasten übernehmen.
Es kann aber alles, was man für einen ordentlichen, modernen Saugroboter ohne Cloud braucht.

Valetudo ist zwar unter der Apache-Lizenz 2.0 veröffentlicht und damit eindeutig FOSS. Sein Führungs- und Entwicklungsmodell
ist aber als „Freeware mit verfügbarem Quelltext“ zu verstehen. Bei den Freiheiten, die echte FOSS bietet, ist es offensichtlich viel mehr als das.
Es ist aber nicht die FOSS, die nur „von der Community getrieben“ kennt, wie man es durch die Vereinnahmung durch Konzerne vielleicht gewohnt ist und erwartet, wenn man „FOSS“ liest.

Mehr dazu steht im [Leitfaden für Neulinge](https://valetudo.cloud/pages/general/newcomer-guide/),
in den [ersten Schritten](https://valetudo.cloud/pages/general/getting-started/)
und allgemein in der Dokumentation unter [https://valetudo.cloud](https://valetudo.cloud) (alles auf Englisch).

Dort gibt es auch eine Liste der [unterstützten Roboter](https://valetudo.cloud/pages/general/supported-robots/).

Wenn du etwas weniger Eigenwilliges suchst, das ebenfalls einen „modernen Saugroboter ohne Cloud mit Home Assistant“ ermöglicht, sieh dir den [Roborock Local Server](https://github.com/Python-roborock/local_roborock_server) von [Luke Lashley](https://github.com/Lash-L) an.

## Screenshots

### Smartphone
<img width="360" src="https://github.com/user-attachments/assets/21b6cb92-43e8-4c49-b7f4-e15bedaab094" /> <img width="360" src="https://github.com/user-attachments/assets/e4b32931-1116-4d19-bece-e48746a89664" />

<img width="360" src="https://github.com/user-attachments/assets/4fdad83d-3df1-4d24-929b-004ce6b3bff0" /> <img width="360" src="https://github.com/user-attachments/assets/422d54c8-6546-4616-9cd6-c1239be78c32" />

### Tablet und PC

<img width="1024" src="https://github.com/user-attachments/assets/28e7dea0-db0a-482b-92ba-8e9774b2416f" />

<img width="1024" src="https://github.com/user-attachments/assets/f9217069-ee10-42f4-8897-0c90703201b7" />

<img width="1024" src="https://github.com/user-attachments/assets/d7281e75-32c7-4a1e-a10b-95aef3b06a78" />


## Valetudo ist ein Garten
Dieses Projekt ist das Hobby irgendeines Typen aus dem Internet. Es gibt nicht die Absicht, es zu vermarkten, es wachsen zu lassen
oder die Zielgruppe zu vergrößern. Tatsächlich ist genau das ausdrücklich nicht gewollt.

Stell dir Valetudo als einen öffentlichen Garten in Privatbesitz vor. Du kannst ihn jederzeit kostenlos besuchen und genießen.
Du kannst dort Zeit verbringen und beliebig viele Freunde mitbringen, die ihn mit dir genießen.
Du kannst auf den angelegten Wegen spazieren. Du kannst dich auf ein Stück Wiese setzen und vielleicht eine Ente beobachten oder so.
Wenn es dir wirklich gefällt und du den Garten unterstützen möchtest, kannst du am Eingang etwas ins Trinkgeldglas werfen.

Du kannst dich davon inspirieren lassen, das in deinen eigenen Garten mitnehmen, ihm eine persönliche Note geben und es nach Bedarf anpassen.
Du kannst sogar freundliche Vorschläge machen, wenn du eine richtig gute Idee hast, die zur bestehenden Vision passt.

Aber letztlich musst du verstehen, dass er trotzdem in Privatbesitz ist. Du bist auf dem Grundstück eines anderen,
über das du keinerlei Macht hast. Du musst den nötigen Respekt zeigen. Und vor allem musst du
verstehen, dass es ein Geschenk ist, dich in diesen Garten zu lassen, und es auch so behandeln.

Wenn dir dieser Garten nicht gefällt, weil du seinen Aufbau nicht magst, weil dir etwas fehlt oder weil
ich dort drüben die falschen Blumen gepflanzt habe, ist das in Ordnung. Dann ist er einfach nichts für dich. Du kannst jederzeit gehen.

Es gibt schlicht keine Grundlage dafür, Änderungen am Garten zu verlangen. Es spielt keine Rolle, ob dadurch mehr Leute kämen
oder ob alle anderen Gärten der Stadt etwas auf eine bestimmte Art machen. Es spielt auch keine Rolle, ob du eine andere Vorstellung davon hast,
was ein Garten überhaupt ist.<br/>
Letztlich ist das hier einfach ein Privatgrundstück mit freiem Zugang für alle, als Geschenk an jeden.

In der Softwareentwicklung hat _jeder_ Zugang zu unendlich viel unbebautem Land, das man jederzeit für sich beanspruchen kann.
Wenn also ein Garten nach einer bestimmten Vision entsteht, nimmt das niemandem die Möglichkeit, einen eigenen Garten mit einer anderen Vision anzulegen.

## Weitere Fragen?

> [!IMPORTANT]
> Bevor du fragst, beitrittst oder dich beteiligst, denk daran, dass du eine Werkstatt betrittst, die aus naivem Optimismus heraus unter strengen Bedingungen teilweise für die Öffentlichkeit geöffnet wurde.
>
> Ich verbringe dort meine Freizeit, und wie jeder Mensch möchte ich sie angenehm und mit Leuten verbringen, die mich verstehen und respektieren.
> Anders als zum Beispiel an deinem Arbeitsplatz, wo nur erwartet wird, dass man sich gegenseitig toleriert, kann Verständnis an so einem Ort nicht freiwillig sein, weil die Rechnung, die ihn möglich macht, sonst nicht aufginge.
>
> Einfach gesagt heißt das, dass du bei einem _Seufzer_ gesperrt wirst. (Kein Tippfehler)

1. [dust_announce: sehr seltene Neuigkeiten zu Valetudo und zum Rooten](https://t.me/dust_announce)

2. [Telegram-Gruppe zu Valetudo](https://t.me/+2MsKV8kILxJhNDAy)

3. [Du wurdest also gesperrt?](https://valetudo.cloud/pages/general/so-youve-been-banned/)

Alle anderen Kanäle wie IRC, Matrix oder Reddit sind inoffiziell, haben nichts mit dem Projekt zu tun und können falsche oder veraltete Informationen enthalten.

Das [Valetudo Premium Support System VPSS](https://github.com/Hypfer/HotlineValetudo) erreichst du unter [\+495021 / 9039940](tel:+4950219039940).<br/>
Aus Datenschutzgründen empfiehlt es sich, mit vorangestelltem `#31#` die Rufnummer zu unterdrücken, aber das ist deine Sache.

## Mitwirken

Lies bitte zuerst die [./CONTRIBUTING.md](./CONTRIBUTING.md).

## Sterne

[<img src="assets/misc/star-history.svg" alt="Sterne">](https://en.wikipedia.org/wiki/Lists_of_stars)
