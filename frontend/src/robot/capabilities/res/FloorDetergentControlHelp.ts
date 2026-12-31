export const FloorDetergentControlHelp = `
## Floor Detergents

The dock has two detergent tanks. Here you can note what you've filled into each of them and select which one should be
used for which floor material.

The material of each room is the one configured on the map in the segment management.
Rooms without a material and everything that can't be assigned to a room such as zone cleanups use "Other floors".

### How it works

The firmware can only switch the tanks for the whole dock and not per room.
Valetudo therefore groups the rooms by tank and cleans them in multiple runs. In between runs, the robot returns to the dock,
the mops are washed and only then the tank is switched.

"Drain before switching" also empties the internal water tank of the robot, so that the detergents don't mix.
This takes a few minutes.

### Limitations

- Cleanups started with the button on the robot or dock use whatever tank was selected last, which usually is the one for "Other floors"
- If you want to cancel a cleanup, do it with Valetudo. If it is ended with the buttons, Valetudo will continue with the next group
- Rooms that are only vacuumed don't need a tank and are cleaned together with the others
- Splitting full cleanups means that areas that aren't part of any room won't be cleaned
- The firmware only uses tank B if "Pet Obstacle Avoidance" is enabled, as it is meant for pet odor cleaners.
  Valetudo enables that setting whenever tank B is selected. If you turn it off, nothing will be taken from tank B

### Tank status

The dock view shows for each tank if it is switched on. That is not a fill level.
In the firmware values, tank A is 0 (off) or 1 (on) and tank B is 0 (off), 1 (once per week) or 2 (every mop wash).
Valetudo uses 2 for tank B. The only known detergent status reported by
the firmware is shared by both tanks. The diagnostics can help to find out if there is one per tank.

The vendor only approves its own detergents. Never combine products that react with each other, such as
acidic cleaners and anything containing chlorine.
`;
