export const UpdaterHelp = `
## Updater

The Valetudo updater is a convenience feature aiming to make life with Valetudo a bit easier.

As it is built with privacy in mind, you will have to manually click a button to make it search for newer versions of Valetudo.
No daily update check means no daily pings to some external server.

By default, it's polling the GitHub API, meaning that I am not able to collect any data about you.

With the Update Channel in the Valetudo Options, you can select where updates come from:
- MOVA 50 DE SBMOD: This modified version. It will always update to the newest release
- Main (Original): The unmodified Valetudo. Selecting this and then updating replaces this modified version with the original
- Custom address: The releases of any other fork on GitHub or the files in a directory on any other webserver

Before a downloaded version can be installed, its checksum, its processor type and whether it supports this robot are checked.
This doesn't protect you from malicious software. Only use sources you trust.

**Note: The updater of the original will always try to update you to the next chronological release. If you're multiple releases behind,
you will have to update multiple times in a row.**

As the updater is just a convenience feature, there might be situations in which it doesn't work. In those situations,
you will have to do a manual update, which usually involves SSH access to the robot.

Sometimes, a configuration change might enable you to use the updater. In other instances, your model of robot might not
be able to use the updater at all as there's not enough storage built in. This is not a bug. That's just how it is.

It is also worth noting that the updater won't update the robots firmware. It only updates the Valetudo binary.

`;
