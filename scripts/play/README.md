# Playing the game from the command line

This tool lets you play the game the way a person does: you send key presses and mouse moves, and
you get back a picture of the screen. Between your commands the game stands still, so take your
time to look and think. You see only what a player sees.

## Start and stop

```
node scripts/play/play.mjs start --fresh     # open the game with no saved game; prints the first screenshot
node scripts/play/play.mjs stop              # close it when you are done
```

The screen is 1280x720 pixels. Screenshots are numbered files in `shots/play/`; open them to look.

## Commands

Give one command, or several separated by `;`. One screenshot is taken after the last command
(add `--each` to get one after every command).

| Command | What it does |
| --- | --- |
| `wait 2` | let the game run for 2 seconds |
| `key E` | tap a key, then let the game run half a second (`key E 2` = two seconds) |
| `hold W 3` | hold a key for 3 seconds; several keys: `hold W+Shift 3` |
| `click` | left click in the middle of the screen; `click 640 400` at a spot; `click 640 400 1.2` holds the button 1.2 s |
| `rclick` | the same with the right button; `rclick 640 360 2` holds it 2 s |
| `combo W 3` | click 3 times while holding W (`combo - 4` = four clicks, no key) |
| `look 300 0` | turn the view like moving the mouse 300 pixels right (negative = left; second number = down) |
| `wheel 2` | turn the mouse wheel 2 notches (negative = the other way) |
| `move 640 300` | move the mouse pointer there without clicking |
| `shot` | just take a screenshot |

Keys: letters, digits, `space`, `shift`, `ctrl`, `tab`, `esc`, `enter`, `up`, `down`, `left`, `right`.

Examples:

```
node scripts/play/play.mjs "hold W 2; look 200 0; hold W+Shift 2"
node scripts/play/play.mjs --each "key I; click 400 300; key I"
```

The game itself tells you which keys do what; finding that out is part of playing.
