[Deutsch](#mitwirkende) | [English](#contributors)

# Mitwirkende

Dieser Fork baut auf der Arbeit anderer auf. Alle genannten Projekte stehen unter der [Apache-Lizenz 2.0](LICENSE).

| Projekt | Beitrag |
| --- | --- |
| [Valetudo](https://github.com/Hypfer/Valetudo) von Sören Beye (Hypfer) und [weiteren Mitwirkenden](https://github.com/Hypfer/Valetudo/graphs/contributors) | Das Original, auf dem alles basiert |
| [Euclido](https://github.com/LjLies/Euclido) von LjL | Karte drehen, Flecken ausblenden, Tastatur und Rückgängig, Korrektur beim Ziehen |
| [Valetudo-Fork von Chorty](https://github.com/Chorty/Valetudo) | Tasten für Moppwäsche und Trocknung, MQTT ohne Überlappung |
| [microWakeWord](https://github.com/kahrendt/microWakeWord) von Kevin Ahrendt, [ESPHome](https://github.com/esphome/micro-wake-word-models), [Linux Voice Assistant](https://github.com/OHF-Voice/linux-voice-assistant) der Open Home Foundation | Modelle der Aktivierungswörter für den Sprachassistenten |
| [TensorFlow Lite Micro](https://github.com/tensorflow/tflite-micro) | Vorlage für die Aufbereitung des Tons bei der Erkennung |

## Übernommene Commits

| Funktion | Original-Commits | Branch hier |
| --- | --- | --- |
| Karte drehen | Euclido: [`89269573`](https://github.com/LjLies/Euclido/commit/8926957367cf0967b85da3bc2f90427c7b4114c1), [`2d51db16`](https://github.com/LjLies/Euclido/commit/2d51db1630249aaa9e057c278c0c92527fbf1d93), [`715f0578`](https://github.com/LjLies/Euclido/commit/715f0578e6401370aa2875f7daa3740b9481c90a) | `feature/map-rotation` |
| Flecken ausblenden | Euclido: [`f835bc93`](https://github.com/LjLies/Euclido/commit/f835bc935cee60a843be9f7c1afc806be13683c0), [`4d8f8619`](https://github.com/LjLies/Euclido/commit/4d8f8619903a8a6a9cdc3dd66f58d6ea9851f12e) | `feature/map-hide-specks` |
| Tastatur und Rückgängig | Euclido: [`872c192c`](https://github.com/LjLies/Euclido/commit/872c192cefe6befde9f486a3d3e78ecadd0adc93), [`5feb4719`](https://github.com/LjLies/Euclido/commit/5feb4719ac5ddb13f0bf57bafaa504b670b956d3), [`feb91db6`](https://github.com/LjLies/Euclido/commit/feb91db6c9f93cb3c09feb5c170848438014a1c7) | `feature/map-keyboard` |
| Korrektur beim Ziehen | Euclido: [`20ff6b35`](https://github.com/LjLies/Euclido/commit/20ff6b350dac79f0de6eb10bdbd114574d83f299) | `feature/map-drag-fix` |
| Tasten für Moppwäsche und Trocknung | Chorty: [`ce472c11`](https://github.com/Chorty/Valetudo/commit/ce472c11e2ee353d73f41c3b0af306613fbf75d2) (teilweise) | `feature/mqtt-dock-buttons` |
| MQTT ohne Überlappung | Chorty: [`6f3f3282`](https://github.com/Chorty/Valetudo/commit/6f3f3282000e9a6494068e3d0db22bb3fd836bca) (teilweise) | `feature/mqtt-refresh-guard` |

Bei jedem übernommenen Commit steht die Quelle in der Beschreibung.

---

# Contributors

This fork builds upon the work of others. All projects listed here are licensed under the [Apache License 2.0](LICENSE).

| Project | Contribution |
| --- | --- |
| [Valetudo](https://github.com/Hypfer/Valetudo) by Sören Beye (Hypfer) and [other contributors](https://github.com/Hypfer/Valetudo/graphs/contributors) | The original everything is based on |
| [Euclido](https://github.com/LjLies/Euclido) by LjL | Map rotation, hiding specks, keyboard and undo, dragging fix |
| [Valetudo fork by Chorty](https://github.com/Chorty/Valetudo) | Buttons for mop washing and drying, no overlapping MQTT refreshes |
| [microWakeWord](https://github.com/kahrendt/microWakeWord) by Kevin Ahrendt, [ESPHome](https://github.com/esphome/micro-wake-word-models), [Linux Voice Assistant](https://github.com/OHF-Voice/linux-voice-assistant) by the Open Home Foundation | Models of the wake words for the voice assistant |
| [TensorFlow Lite Micro](https://github.com/tensorflow/tflite-micro) | Basis for the audio preprocessing of the detection |

## Commits taken from other forks

| Feature | Original commits | Branch here |
| --- | --- | --- |
| Rotate the map | Euclido: [`89269573`](https://github.com/LjLies/Euclido/commit/8926957367cf0967b85da3bc2f90427c7b4114c1), [`2d51db16`](https://github.com/LjLies/Euclido/commit/2d51db1630249aaa9e057c278c0c92527fbf1d93), [`715f0578`](https://github.com/LjLies/Euclido/commit/715f0578e6401370aa2875f7daa3740b9481c90a) | `feature/map-rotation` |
| Hide specks | Euclido: [`f835bc93`](https://github.com/LjLies/Euclido/commit/f835bc935cee60a843be9f7c1afc806be13683c0), [`4d8f8619`](https://github.com/LjLies/Euclido/commit/4d8f8619903a8a6a9cdc3dd66f58d6ea9851f12e) | `feature/map-hide-specks` |
| Keyboard and undo | Euclido: [`872c192c`](https://github.com/LjLies/Euclido/commit/872c192cefe6befde9f486a3d3e78ecadd0adc93), [`5feb4719`](https://github.com/LjLies/Euclido/commit/5feb4719ac5ddb13f0bf57bafaa504b670b956d3), [`feb91db6`](https://github.com/LjLies/Euclido/commit/feb91db6c9f93cb3c09feb5c170848438014a1c7) | `feature/map-keyboard` |
| Dragging fix | Euclido: [`20ff6b35`](https://github.com/LjLies/Euclido/commit/20ff6b350dac79f0de6eb10bdbd114574d83f299) | `feature/map-drag-fix` |
| Buttons for mop washing and drying | Chorty: [`ce472c11`](https://github.com/Chorty/Valetudo/commit/ce472c11e2ee353d73f41c3b0af306613fbf75d2) (partially) | `feature/mqtt-dock-buttons` |
| No overlapping MQTT refreshes | Chorty: [`6f3f3282`](https://github.com/Chorty/Valetudo/commit/6f3f3282000e9a6494068e3d0db22bb3fd836bca) (partially) | `feature/mqtt-refresh-guard` |

Every commit that was taken names its source in its description.
