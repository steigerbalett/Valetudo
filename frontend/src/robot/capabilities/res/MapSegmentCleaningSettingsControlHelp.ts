export const MapSegmentCleaningSettingsControlHelp = `
## Room Settings

With this, each room can have its own mode, fan speed, water grade and number of passes.

These settings are stored on the robot as part of the map. As long as they are enabled, the robot uses them for full
cleanups as well as for segment cleanups. The mode, fan speed, water grade and passes selected on the home page are then
ignored for these rooms. Zone cleanups are not affected.

If you just want to use the same settings everywhere, leave this disabled.

### Different settings for a single cleanup

To, for example, only mop the kitchen once, change the mode, fan speed or water grade on the home page and start the cleanup
there. Valetudo then uses what is selected on the home page, including the passes, for just that cleanup.
The switch below the mode shows and controls that. Afterwards, the Room Settings are used again.

### Vacuum then Mop

The firmware does not offer this for individual rooms. Valetudo therefore cleans these rooms in a separate run, for which it
temporarily changes the global settings. Afterwards, the previous settings are restored.
If you have rooms with different modes, fan speeds, water grades or passes, there will be multiple runs.

This only works for cleanups started with Valetudo. If started with the button on the robot or dock, these rooms will be
vacuumed and mopped at the same time.

### Good to know

- The settings can't be changed during a cleanup
- After saving, Valetudo waits for the robot to report the new settings. This can take a few seconds
- Combining or splitting rooms on the map may reset their settings
`;
