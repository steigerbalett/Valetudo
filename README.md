[Deutsch](README.de.md) | **English**

# Valetudo for the MOVA V50 Ultra Complete

> [!IMPORTANT]
> **This fork is made for the MOVA V50 Ultra Complete** (`mova.vacuum.r2582h`).
> It is based on [Valetudo](https://github.com/Hypfer/Valetudo) by Sören Beye (Hypfer) but not an official part of it.
> Please don't ask the original project for help with this fork.

## Additions and changes compared to the original

### Cleaning

- **Detergent by floor material:** Select which of the two tanks is used for wood, tiles and all other floors, or that none is used. Rooms with different detergents are cleaned one after another in multiple runs. The firmware always uses a fixed dose, which can't be changed
- **Both detergent tanks in the dock view:** shows which tank is currently switched on
- **Room settings:** mode, fan speed, water grade and iterations for each room
- **Vacuum, then mop:** also for individual rooms
- **One-time settings:** The values of the home page can take precedence over the room settings for the next cleanup, for example to only mop the kitchen
- **Cleanup progress and remaining mop drying time** in the statistics and via MQTT
- **More quirks,** as far as the firmware supports them: mop temperature, how often to clean below low furniture, do not disturb behaviour (no resume, no auto-empty, reduced volume), hair compression, mop washing based on dirt, UV light, stains, large particles and pet areas

### Map

- **Rotate the map** in steps of 90°, applies to all devices
- **Hide specks outside the rooms** caused by windows and reflections
- **Edit zones and walls with the keyboard,** including undo

  | Key | Effect |
  | --- | --- |
  | Delete or Backspace | Delete the selection |
  | Arrow keys | Move by one map pixel, with Shift by ten |
  | Tab, Shift+Tab | Select the next or previous zone or wall |
  | Esc | Deselect |
  | Ctrl+Z | Undo the latest change, in the editors for restrictions and annotations |

- **Fix:** Dragging something across another line no longer moves the wrong one

### Home Assistant and MQTT

- **Buttons for mop washing and mop drying,** each to start and to stop
- **Voice assistant:** The robot listens for a wake word and answers using Home Assistant, similar to an Echo. Off by default, see [Setting up the voice assistant](#setting-up-the-voice-assistant)
- **MQTT refreshes no longer overlap** if the robot is slow to respond

### User interface and updates

- **Translated user interface** in German, French, Italian and Swedish. More languages are simple JSON files, see [util/i18n](util/i18n/README.md)
- **Tidier menu:** The groups "Misc" and "Links" can be collapsed, which is remembered by the browser
- **Own update channel** "MOVA 50 DE SBMOD", can be switched to "Main (Original)". With **Select version**, the updater also loads an older release of this fork
- **Custom update address:** the channel "Custom address" loads the releases of any other fork on GitHub or the files in a directory on your own webserver, see [FORK.md](FORK.md) (German)
- **Check before installing:** An update can only be installed if its checksum is correct, the file is Valetudo for the right processor and it supports this robot. This doesn't protect from malicious software, so only use sources you trust
- **Automatic releases** and a daily check for new Valetudo versions

Branches, versions and automation are described in [FORK.md](FORK.md) (German).

Some of these features were taken from other forks. Who made them and the original commits are listed in [CONTRIBUTORS.md](CONTRIBUTORS.md).

## Setting up the voice assistant

The V50 has three microphones and a speaker. This makes it a voice assistant for Home Assistant.
The wake word is detected by the robot itself. Only after that, sound is sent to Home Assistant, which also speaks the answer.

> [!NOTE]
> This has been checked with a real Home Assistant (2026.2.3 and 2026.12.3, also using https) and a simulated robot. So far, only the microphones are confirmed on the V50.

It requires a [voice assistant in Home Assistant](https://www.home-assistant.io/voice_control/) with speech-to-text and text-to-speech.

1. Open **Options → Connectivity → Voice Assistant** in Valetudo, enable **Voice assistant enabled** and save
2. Click **Test speaker**. There should be four tones. The microphone level moves when you speak
3. Say "Okay Nabu". The word and the time show up at **Last detected**, even without Home Assistant
4. In Home Assistant, add the discovered ESPHome device at **Settings → Devices & services**. If nothing was discovered, add the integration **ESPHome** using the IP address of the robot and port `6053`

**Encryption key:** The connection is encrypted. Home Assistant sets the key by itself the first time it connects. After that, the robot only accepts that key.
Therefore, add the robot right after enabling the voice assistant. If Home Assistant asks for a key anyway, it is shown on the same page in Valetudo. It can also be forgotten there, for example after moving Home Assistant.

**Home Assistant using https:** Your own certificate works, the robot doesn't verify it. At **Settings → System → Network**, the URL has to contain a name, such as `https://homeassistant.local:8123`. With https, Home Assistant doesn't accept an IP address there, and the device then lacks the assistant. If the robot doesn't know the name, it uses the address Home Assistant is connected from.

The page of the device in Home Assistant then offers:

| Setting | Effect |
| --- | --- |
| Wake word, Wake word 2 | "Okay Nabu", "Hey Jarvis", "Hey Mycroft" or "Alexa". Two of them can be active at the same time |
| Assistant, Assistant 2 | Which assistant answers to which wake word |
| Mute microphone | Mutes the microphones of the robot |
| Media player | Volume, announcements and music |

- **Your own wake words** for [microWakeWord](https://github.com/kahrendt/microWakeWord) go into the folder `custom_wake_words` next to `configuration.yaml`, each as a `.json` and a `.tflite` file. They can be selected after restarting Home Assistant
- **To cancel answers, announcements and timers,** say "Stop". The robot might not always hear it while it is speaking loudly itself
- **While the robot is moving,** it doesn't listen, as it is too loud. This can be changed
- **When disabled,** the microphones are off as well and nothing additional is running

## Installing the German voice pack

This makes the robot speak German. It has nothing to do with the language of the web interface.
The firmware usually can't reach the server of the vendor. Therefore, the PC provides the file using [valetudo-helper-httpbridge](https://github.com/Hypfer/valetudo-helper-httpbridge).

**Which PC?** [Windows](#guide-for-windows) | [Linux](#guide-for-linux). Each guide is complete on its own.

> [!NOTE]
> So far, this has only been checked with a simulated robot and is not yet confirmed on a V50.

- The PC is in the same network as the robot, and the robot is in its dock
- Replace `ROBOT-IP` and `PC-IP` with the actual addresses and `v50_key` with your SSH key

### Guide for Windows

All commands are for a regular PowerShell unless stated otherwise.

#### 1. Check the model

```powershell
ssh -i v50_key root@ROBOT-IP "grep model /data/config/miio/device.conf"
```

The output has to be `model=mova.vacuum.r2582h`. Otherwise, read [Other models](#other-models) first.

#### 2. Download the files

```powershell
mkdir C:\v50-sprache\www
cd C:\v50-sprache
curl.exe -fLO https://github.com/Hypfer/valetudo-helper-httpbridge/releases/download/2023.08.0/valetudo-helper-httpbridge.exe
curl.exe -fL -o www\v50-de.tar.gz https://oss.iot.dreame.life/dreame-product/resources/7d66da402ed564234b3dae25a575835b
(Get-FileHash .\www\v50-de.tar.gz -Algorithm MD5).Hash.ToLower()
```

The output of the last command has to be `7d66da402ed564234b3dae25a575835b`.

#### 3. Open the firewall

In a PowerShell running **as administrator**:

```powershell
New-NetFirewallRule -DisplayName "V50 Sprachpaket" -Direction Inbound -Protocol TCP -LocalPort 1337 -RemoteAddress LocalSubnet -Action Allow
```

#### 4. Provide the file

```powershell
cd C:\v50-sprache
.\valetudo-helper-httpbridge.exe -p 1337
```

The program shows addresses such as `http://192.168.1.50:1337/`. This is your `PC-IP`. Leave the window open.

To test it, open the address on a phone in the same Wi-Fi network. `v50-de.tar.gz` has to be listed there.

#### 5. Install it in Valetudo

Open `http://ROBOT-IP` and go to **Robot Options → Misc → System Options → Voice packs**:

| Field | Value |
| --- | --- |
| URL | `http://PC-IP:1337/v50-de.tar.gz` |
| Language code | `DE` |
| Hash | `7d66da402ed564234b3dae25a575835b` |

Click **Set voice pack** and reload the page after a short while. Use **Locate Robot** to hear if the robot speaks German. There's no need to reboot it.

#### 6. Clean up

Stop the program with Ctrl+C. While it is running, everyone in the network can upload files to the PC.

Then remove the firewall rule in the PowerShell running **as administrator**:

```powershell
Remove-NetFirewallRule -DisplayName "V50 Sprachpaket"
```

### Guide for Linux

The commands are for Debian and Ubuntu on a PC with an Intel or AMD processor.

#### 1. Check the model

```bash
ssh -i v50_key root@ROBOT-IP "grep model /data/config/miio/device.conf"
```

The output has to be `model=mova.vacuum.r2582h`. Otherwise, read [Other models](#other-models) first.

#### 2. Download the files

```bash
sudo apt install -y curl
mkdir -p ~/v50-sprache/www
cd ~/v50-sprache
curl -fLO https://github.com/Hypfer/valetudo-helper-httpbridge/releases/download/2023.08.0/valetudo-helper-httpbridge-amd64
chmod +x valetudo-helper-httpbridge-amd64
curl -fL -o www/v50-de.tar.gz https://oss.iot.dreame.life/dreame-product/resources/7d66da402ed564234b3dae25a575835b
md5sum www/v50-de.tar.gz
```

The output of the last command has to be `7d66da402ed564234b3dae25a575835b`.

#### 3. Provide the file

```bash
cd ~/v50-sprache
./valetudo-helper-httpbridge-amd64 -p 1337
```

The program shows addresses such as `http://192.168.1.50:1337/`. This is your `PC-IP`. Leave the window open.

To test it, open the address on a phone in the same Wi-Fi network. `v50-de.tar.gz` has to be listed there.

#### 4. Install it in Valetudo

Open `http://ROBOT-IP` and go to **Robot Options → Misc → System Options → Voice packs**:

| Field | Value |
| --- | --- |
| URL | `http://PC-IP:1337/v50-de.tar.gz` |
| Language code | `DE` |
| Hash | `7d66da402ed564234b3dae25a575835b` |

Click **Set voice pack** and reload the page after a short while. Use **Locate Robot** to hear if the robot speaks German. There's no need to reboot it.

#### 5. Clean up

Stop the program with Ctrl+C. While it is running, everyone in the network can upload files to the PC.

### Other models

Address and checksum depend on the model, and the guides use the ones for the `r2582h`.
For other models, replace the address in step 2, and the checksum in step 2 and in the field **Hash**.

| Model | Checksum (MD5) of the German pack |
| --- | --- |
| `mova.vacuum.r2582h` | `7d66da402ed564234b3dae25a575835b` |
| `mova.vacuum.r2525h` | `7094a1b8d913659d73d6482c540ad305` |

For all others and for other languages, they can be found in `https://awsde0.fds.api.xiaomi.com/dreame-product/MODEL/voices/soundpackage.json`. German is the entry with `"id":"DE"`.

### Troubleshooting

| Problem | Solution |
| --- | --- |
| Port 1337 is in use | Start with `-p 8080` and also change the port in the firewall rule and the URL |
| The page doesn't open on the phone | Check `PC-IP` and (on Windows) the firewall rule, don't use the guest Wi-Fi |
| `v50-de.tar.gz` isn't listed | The file has to be in the folder `www` and the program has to be started from the folder above it |
| "Error installing voice pack" | Open the URL in a browser and compare the checksum again |
| The robot still speaks English | Use the language code `VA` instead of `DE` |
| Back to English | Use the language code `EN` and leave URL and hash filled in |

---

# README of the original

<div align="center">
    <img src="https://github.com/Hypfer/Valetudo/blob/master/assets/logo/valetudo_logo_with_name.svg" width="800" alt="valetudo">
    <p align="center"><h2>Free your vacuum from the cloud</h2></p>
</div>

Valetudo is a cloud replacement for vacuum robots enabling local-only operation. It is not a custom firmware.<br/>
Here's a diagram illustrating the core operation principle:

[<img src="https://github.com/Hypfer/valetudo/raw/master/docs/pages/general/img/operation_principle.png" height=450>](https://github.com/Hypfer/valetudo/raw/master/docs/pages/general/img/operation_principle.png)

You can think of it as a (quoting a user) "brain parasite" for the vendor firmware.

This comes with pro's and con's, with the main pro being that we get to benefit from the hundreds of thousands of hours of
R&D the vendors put into their firmwares, but without the cloud and account requirements.

As such, it protects your data through not sharing it with anyone by being fully local, saves you from in-app ads, upselling, sudden subscriptions
and all the other fun enshittification tactics and playbooks.

Valetudo aims to be a generic abstraction, providing a responsive webinterface that allows control of the robot.
It can be used on phones, tablets as well as your desktop computer.

To integrate with other systems, it provides a REST-interface with inbuilt Swagger UI as documentation.
Additionally, it integrates with Home Assistant and other smarthome systems using MQTT.

Being a generic abstraction, Valetudo won't be a "feature-complete" reimplementation of the vendor apps, as that would also
mean inheriting all of their technical debt.
It does however support everything you need to have a proper, modern, cloud-free robot vacuum.

While being published under the Apache-2.0 license and clearly being FOSS, the governance and development model Valetudo operates under
is to be understood as that of "Freeware with source available". It is evidently much more than that when it comes to the freedoms provided by true FOSS,
but it is not the FOSS that only knows "community-driven" you might be used to from corporate co-option and come to expect when you read "FOSS".

For more information, check out the [newcomer guide](https://valetudo.cloud/pages/general/newcomer-guide/),
the [getting started guide](https://valetudo.cloud/pages/general/getting-started/) 
and also the docs in general at [https://valetudo.cloud](https://valetudo.cloud)

There, you will find a list of [supported robots](https://valetudo.cloud/pages/general/supported-robots/).

If you're looking for something less opinionated that also achieves "cloud-free modern vacuum robot connected to home assistant", check out [Roborock Local Server](https://github.com/Python-roborock/local_roborock_server) by [Luke Lashley](https://github.com/Lash-L).

## Screenshots

### Phone/Mobile
<img width="360" src="https://github.com/user-attachments/assets/21b6cb92-43e8-4c49-b7f4-e15bedaab094" /> <img width="360" src="https://github.com/user-attachments/assets/e4b32931-1116-4d19-bece-e48746a89664" />

<img width="360" src="https://github.com/user-attachments/assets/4fdad83d-3df1-4d24-929b-004ce6b3bff0" /> <img width="360" src="https://github.com/user-attachments/assets/422d54c8-6546-4616-9cd6-c1239be78c32" />

### Tablet/Desktop

<img width="1024" src="https://github.com/user-attachments/assets/28e7dea0-db0a-482b-92ba-8e9774b2416f" />

<img width="1024" src="https://github.com/user-attachments/assets/f9217069-ee10-42f4-8897-0c90703201b7" />

<img width="1024" src="https://github.com/user-attachments/assets/d7281e75-32c7-4a1e-a10b-95aef3b06a78" />


## Valetudo is a garden
This project is the hobby of some random guy on the internet. There is no intent to commercialize it, grow it
or expand the target audience of it. In fact, there is intent to explicitly not do that.

Think of Valetudo as a privately-owned public garden. You can visit it any time for free and enjoy it.
You can spend time there, and you can bring an infinite amount of friends with you to enjoy it.
You can walk the pathways built there. You can sit on some patch of grass and maybe watch a Duck or something.
You can leave a tip in the tip jar at the entrance if you really enjoy it and want to support it flourish.

You can take inspiration from it and bring that home to your own garden, giving it a personal twist and adapting it as needed.
You can even make friendly suggestions if you have a really good idea that ties into the vision that is already there.

But, at the end of the day, you must understand that it is still privately-owned. You're on someone else's property
over which you have no power at all. You will have to show the necessary respect. And - most importantly - you need to
understand that letting you into this garden is a gift and should be treated as such.

If you don't like this garden because you don't like how it's structured, or you feel like it's missing something, or maybe
I choose the wrong flowers to plant over there that's fine. It's just not for you then. You can leave at any time.

There is simply no ground to stand on to demand change to the garden. It doesn't matter if it would attract more people
or if all the other gardens in town are doing something in a specific way. It doesn't matter if your idea of what gardens
even are differs.<br/>
This at the end of the day is simply private property with free public access as a gift to everyone.

When it comes to software development, _everyone_ has access to infinite plots of undeveloped land that they can claim at any time.
Therefore, a garden being build with a specific vision does not take away the ability for anyone else to build their own garden with a different vision.

## Further questions?

> [!IMPORTANT]  
> Before asking/joining/interacting, remember that you're entering a workshop that - fueled by naive optimism - was made partially accessible to the public under strict conditions.
>
> I hang out there in my free time, and, as any human, I'd like to spend my free time pleasantly and surrounded by people that understand and respect me.
> Contrary to e.g. your workplace, where tolerating is all that is expected of you, understanding cannot be made optional in such a space, as the economics that allow it to exist would otherwise not work out.
>
> In layman's terms, this means that you will be banned on _sigh_. (Not a typo)

1. [dust_announce - Very low frequency updates about Valetudo and Rooting](https://t.me/dust_announce)

2. [Valetudo Telegram group](https://t.me/+2MsKV8kILxJhNDAy)

3. [So you've been banned?](https://valetudo.cloud/pages/general/so-youve-been-banned/)

Any other mediums such as IRC, Matrix or Reddit are unofficial channels not connected to the project and might contain incorrect or outdated information.

The [Valetudo Premium Support System VPSS](https://github.com/Hypfer/HotlineValetudo) is available via [\+495021 / 9039940](tel:+4950219039940).<br/>
For privacy reasons, caller ID suppression via prefixing with `#31#` is advised, but you do you.

## Contributing

Make sure to familiarize yourself with the [./CONTRIBUTING.md](./CONTRIBUTING.md)

## Stars

[<img src="assets/misc/star-history.svg" alt="Stars">](https://en.wikipedia.org/wiki/Lists_of_stars)