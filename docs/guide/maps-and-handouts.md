# Maps and handouts

[Documentation](../README.md) › Maps and handouts

A handout is either an **image** you upload or a **map** you draw. Add one from the navigator's
**Handouts** section on the DM screen: **+ Handout** for an image, **+ Map** for a map. Handouts
can be sorted into folders (set the folder in **Edit**), and each has a **Notes and key** section
for the map key, what the players see, and secrets.

To change your mind, use the buttons at the top of the handout: **Use an image instead…** on a
map, or **Draw a map instead…** on an image. Each asks first, because the drawing or the image is
removed. **Replace image…** swaps an image for another.

## Images

Drop a file onto the handout, paste one, or click to choose it: PNG, JPG, WebP, GIF or SVG, up to
15 MB. The mouse wheel or a touchpad zooms around the pointer, dragging pans, and **Reset view**
goes back to the start.

## Drawing a map

![The map editor: the toolbar, the legend's colours, and a map with walls, doors, labels, markers, party tokens and fog](../images/map-editor.webp)

The toolbar along the top:

| Tool | What it does |
|---|---|
| Move (hand) | Drag tokens, markers and text; drag empty space to pan; double-click a token, marker or text to edit it |
| Paint (brush) | Paint cells with the chosen legend colour, or **Clear** to blank them. Hold the button and drag to paint a line |
| Fill (bucket) | **Same-colour area** fills the connected cells painted like the one you click. **Up to the walls** fills everything the walls and doors enclose, whatever its colour (the whole grid if there are none) |
| Erase (eraser) | Remove colours, walls, text, markers or tokens |
| Walls (bricks) | Click or drag along the lines between cells for a **Wall**, **Door** or **Secret door**; click one again to remove it. On hexes they go along the hexes' sides, the grid's border included |
| T Text | Click to place a label |
| Markers (pin) | Click to drop the chosen symbol |
| Tokens (dot) | Click to place a token for a party member, or for anyone else (you name it) |
| Fog (cloud) | Turn on **Fog on the players' screen**, then **Reveal** or **Hide** cells; **Hide all** and **Reveal all** do the whole map |

Text and markers can be **DM only**: players never see them.

Also on the toolbar:
- **Undo and redo** (the curved arrows): Ctrl+Z, and Ctrl+Shift+Z or Ctrl+Y (⌘ on a Mac).
- **Fit:** fits the whole map in view.
- **Grid…:** the map's settings:
  - hex or square grid (new maps start as hexes, pointy-top), columns and rows (up to 120 each)
    and cell size. Switching between the two removes the walls and doors, after asking, as they
    don't fit the other shape;
  - the background colour;
  - the legend: name each colour; **+ Colour** adds one, and removing a colour blanks its cells;
  - whether the legend shows on the map;
  - whether players can move their tokens.
- **Export…:** see below.

Wherever you are, the mouse wheel zooms and the middle or right mouse button pans.

## Showing it to players

**Show to players** opens the players' view, for a projector or TV the table can see, while your
own screen keeps the DM's view.

### On a projector or TV

1. Connect the projector or TV to your computer as a second screen: with a cable (HDMI, say), or
   by casting it as an extended display. Set it to extend your desktop, not mirror it, so the two
   screens show different things.
2. Open the map or handout, and click **Show to players**. A second window opens (a pop-up window
   in a browser).
3. Drag that window onto the projector or TV, and click its **Full screen** button (top right,
   faint until you point at it).

Your own screen stays on the DM's view. Everything happens on your computer: nothing goes over a
network, so no one else can reach your campaign, and the screen shows only the players' picture.

### On an iPad

In the [web version](web-version.md), **Show to players** switches the same window to the players'
view, and **← DM screen** switches it back. Show it on a TV by mirroring the iPad (AirPlay, or a
cable).

![The players' view of the same map: the fogged scriptorium is dark, the DM-only markers don't show, and the secret door looks like a wall](../images/players-view.webp)

The players' view follows what you show and how you zoom and pan. On a map, fogged cells stay
covered, along with any tokens, markers, text or walls in them; DM-only text and markers don't
show; and secret doors look like walls. If **Players can move their tokens** is on (in **Grid…**),
the players' view can drag the tokens of party characters (not other tokens, and nothing else on
the map).

## Exporting a map

**Export…** saves the map as:

- **PNG: what the players see:** with fog, no DM-only notes;
- **PNG: the DM's view;**
- **SVG**, the DM's view;
- **Universal VTT (`.dd2vtt`):** the map image with its walls and doors, for Foundry and other
  virtual tabletops that read the format. The walls and doors fit the picture, but the format
  only knows square grids: for a hex map, set the VTT's grid to hexes (pointy-top) and line it up
  with the picture using the VTT's own grid tools.

**Copy link** at the top of any handout copies `[[its name]]`, to paste into notes.
