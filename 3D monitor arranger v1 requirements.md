# 3D monitor arranger: v1 requirements

Dec 28, 2026 · @Caner Uguz

## What to build

Build a browser tool where someone picks monitors from a catalog, arranges them on a to-scale 3D desk, and shares the result as a link or an image. Version 1 uses 10 placeholder monitors with typical dimensions. Its purpose is to prove that the scene, controls, measurements and sharing work before real model data is added.

Each requirement has an ID, such as MOVE-3. “Must” means required for version 1. If a requirement can’t be met, report which one and why instead of substituting different behavior.

**Out of scope for version 1:**

- Custom monitor sizes entered by the user
- Uploaded images, or one wallpaper spanning several monitors
- Accounts, a backend, a database or analytics
- Typed coordinates or free 3D move and rotate handles
- Monitor arms, cables, laptops, speakers or other desk items
- Views from behind the desk
- Branding, marketing pages and pricing

## Units, coordinates and terms

Store distances in millimeters to the nearest 0.1 mm and angles in whole degrees. One layout object holds the desk and every monitor’s state. The scene, measurements, warnings and share link are all derived from it.

| Term | Meaning |
| --- | --- |
| Origin | Center of the desk’s top surface. x increases to the viewer’s right, y increases upward, z increases toward the viewer. |
| Body | The monitor housing without its stand. |
| Active area | The part of the front that lights up. |
| Bezel | Distance from the body’s edge to the active area, including any black border inside the glass. The bottom bezel is the chin. |
| Position | The x, y, z of the center of the body’s front face. On a curved monitor this is the middle of the curve, the point farthest from the viewer. |
| Angle | Rotation around the vertical axis. Positive turns the screen to face the viewer’s right, so a right-hand monitor turned inward has a negative angle. The interface shows “30° left” or “30° right”, never a sign. |
| Tilt | Positive tips the screen to face upward. |
| Orientation | 0, 90, 180 or 270 degrees clockwise as the viewer sees it. At 90 the chin is on the left. |
| Rotation order | Apply orientation first, then tilt, then angle. |
| Side edges | The body’s front left and right edges as the viewer sees them, after orientation is applied. |

## Monitor data

Real models will replace the placeholders later, so the catalog must be data, not code.

- **DATA-1:** Keep the catalog in one standalone JSON file. Adding a monitor must need only a new entry.
- **DATA-2:** Monitor IDs are unique and permanent, because share links depend on them. Use lowercase letters, digits and hyphens.
- **DATA-3:** Validate every entry when the catalog loads and in an automated test. Leave out an invalid entry, log its ID and the reason, and load the rest.
- **DATA-4:** An entry is invalid if a required field is missing, a size is zero or negative, or its outer width or height differs by more than 3 mm from the size calculated in DATA-5.
- **DATA-5:** Draw the body from the active area plus bezels, not from the outer dimensions. Outer height is active height + top bezel + bottom bezel. Flat outer width is active width + left bezel + right bezel.
- **DATA-6:** On curved monitors, active width is measured along the curve and outer width is the straight-line distance between the side edges. With arc = active width + left bezel + right bezel and R = curve radius, outer width = 2 × R × sin(arc ÷ (2 × R)), in radians.
- **DATA-7:** Extend a curved body straight back from its front face, not along the curve’s normal. Otherwise it comes out wider than its real outer width.
- **DATA-8:** The catalog must still work with 100 entries.
- **DATA-9:** While `placeholder` is true, label the monitor “Approximate size” in the interface.

| Field | Notes |
| --- | --- |
| `curveRadiusMm` | `null` for flat monitors. |
| `bodyDepthMm` | Housing thickness. Excludes the curve and the stand. |
| `stand` | `null` when the monitor has no stand and can only be mounted. |
| `stand.minTopMm`, `stand.maxTopMm` | Desk surface to the body’s top edge in landscape, at the lowest and highest stand settings. Equal values mean a fixed height. |
| `stand.baseOffsetMm` | How far the center of the base sits behind the center of the front face. |
| `stand.canPivot` | Whether the stand allows portrait orientation. |

Starter catalog, ready to copy. The sizes are typical for each class and don’t describe specific products.

```json
[
  { "id": "generic-24-fhd", "name": "24-inch FHD", "placeholder": true,
    "diagonalIn": 23.8, "resolution": [1920, 1080], "activeWidthMm": 526.9, "activeHeightMm": 296.4, "curveRadiusMm": null,
    "bezelMm": {"top": 6, "right": 6, "bottom": 14, "left": 6}, "outerWidthMm": 538.9, "outerHeightMm": 316.4, "bodyDepthMm": 50, "bodyColor": "#1b1b1d",
    "stand": {"minTopMm": 365, "maxTopMm": 495, "baseWidthMm": 200, "baseDepthMm": 180, "baseOffsetMm": 40, "canPivot": true, "tiltMinDeg": -5, "tiltMaxDeg": 21} },
  { "id": "generic-24-wuxga", "name": "24-inch WUXGA 16:10", "placeholder": true,
    "diagonalIn": 24.1, "resolution": [1920, 1200], "activeWidthMm": 519.1, "activeHeightMm": 324.4, "curveRadiusMm": null,
    "bezelMm": {"top": 6, "right": 6, "bottom": 12, "left": 6}, "outerWidthMm": 531.1, "outerHeightMm": 342.4, "bodyDepthMm": 50, "bodyColor": "#1b1b1d",
    "stand": {"minTopMm": 385, "maxTopMm": 525, "baseWidthMm": 210, "baseDepthMm": 190, "baseOffsetMm": 40, "canPivot": true, "tiltMinDeg": -5, "tiltMaxDeg": 21} },
  { "id": "generic-27-qhd", "name": "27-inch QHD", "placeholder": true,
    "diagonalIn": 27, "resolution": [2560, 1440], "activeWidthMm": 597.7, "activeHeightMm": 336.2, "curveRadiusMm": null,
    "bezelMm": {"top": 7, "right": 7, "bottom": 12, "left": 7}, "outerWidthMm": 611.7, "outerHeightMm": 355.2, "bodyDepthMm": 50, "bodyColor": "#1b1b1d",
    "stand": {"minTopMm": 385, "maxTopMm": 535, "baseWidthMm": 230, "baseDepthMm": 190, "baseOffsetMm": 40, "canPivot": true, "tiltMinDeg": -5, "tiltMaxDeg": 21} },
  { "id": "generic-27-4k-slim", "name": "27-inch 4K slim", "placeholder": true,
    "diagonalIn": 27, "resolution": [3840, 2160], "activeWidthMm": 597.7, "activeHeightMm": 336.2, "curveRadiusMm": null,
    "bezelMm": {"top": 8, "right": 8, "bottom": 8, "left": 8}, "outerWidthMm": 613.7, "outerHeightMm": 352.2, "bodyDepthMm": 30, "bodyColor": "#c9cbce",
    "stand": {"minTopMm": 400, "maxTopMm": 530, "baseWidthMm": 240, "baseDepthMm": 190, "baseOffsetMm": 40, "canPivot": true, "tiltMinDeg": -5, "tiltMaxDeg": 20} },
  { "id": "generic-27-fhd-chin", "name": "27-inch FHD thick chin, fixed stand", "placeholder": true,
    "diagonalIn": 27, "resolution": [1920, 1080], "activeWidthMm": 597.7, "activeHeightMm": 336.2, "curveRadiusMm": null,
    "bezelMm": {"top": 12, "right": 12, "bottom": 24, "left": 12}, "outerWidthMm": 621.7, "outerHeightMm": 372.2, "bodyDepthMm": 55, "bodyColor": "#1b1b1d",
    "stand": {"minTopMm": 455, "maxTopMm": 455, "baseWidthMm": 450, "baseDepthMm": 190, "baseOffsetMm": 40, "canPivot": false, "tiltMinDeg": -5, "tiltMaxDeg": 15} },
  { "id": "generic-32-4k", "name": "32-inch 4K", "placeholder": true,
    "diagonalIn": 31.5, "resolution": [3840, 2160], "activeWidthMm": 697.3, "activeHeightMm": 392.3, "curveRadiusMm": null,
    "bezelMm": {"top": 8, "right": 8, "bottom": 16, "left": 8}, "outerWidthMm": 713.3, "outerHeightMm": 416.3, "bodyDepthMm": 50, "bodyColor": "#1b1b1d",
    "stand": {"minTopMm": 460, "maxTopMm": 590, "baseWidthMm": 260, "baseDepthMm": 220, "baseOffsetMm": 40, "canPivot": true, "tiltMinDeg": -5, "tiltMaxDeg": 20} },
  { "id": "generic-34-uwqhd-curved", "name": "34-inch ultrawide curved", "placeholder": true,
    "diagonalIn": 34, "resolution": [3440, 1440], "activeWidthMm": 796.6, "activeHeightMm": 333.5, "curveRadiusMm": 1800,
    "bezelMm": {"top": 8, "right": 8, "bottom": 18, "left": 8}, "outerWidthMm": 805.7, "outerHeightMm": 359.5, "bodyDepthMm": 60, "bodyColor": "#1b1b1d",
    "stand": {"minTopMm": 420, "maxTopMm": 530, "baseWidthMm": 290, "baseDepthMm": 240, "baseOffsetMm": 30, "canPivot": false, "tiltMinDeg": -5, "tiltMaxDeg": 20} },
  { "id": "generic-38-uw-curved", "name": "38-inch ultrawide curved", "placeholder": true,
    "diagonalIn": 37.5, "resolution": [3840, 1600], "activeWidthMm": 879.2, "activeHeightMm": 366.3, "curveRadiusMm": 2300,
    "bezelMm": {"top": 8, "right": 8, "bottom": 16, "left": 8}, "outerWidthMm": 889.6, "outerHeightMm": 390.3, "bodyDepthMm": 60, "bodyColor": "#ececec",
    "stand": {"minTopMm": 440, "maxTopMm": 560, "baseWidthMm": 300, "baseDepthMm": 250, "baseOffsetMm": 30, "canPivot": false, "tiltMinDeg": -5, "tiltMaxDeg": 20} },
  { "id": "generic-49-dqhd-curved", "name": "49-inch super ultrawide curved", "placeholder": true,
    "diagonalIn": 49, "resolution": [5120, 1440], "activeWidthMm": 1198.1, "activeHeightMm": 337.0, "curveRadiusMm": 1000,
    "bezelMm": {"top": 10, "right": 10, "bottom": 16, "left": 10}, "outerWidthMm": 1144.2, "outerHeightMm": 363.0, "bodyDepthMm": 70, "bodyColor": "#1b1b1d",
    "stand": {"minTopMm": 420, "maxTopMm": 540, "baseWidthMm": 380, "baseDepthMm": 300, "baseOffsetMm": 30, "canPivot": false, "tiltMinDeg": -3, "tiltMaxDeg": 15} },
  { "id": "generic-28-sdqhd", "name": "28-inch 16:18, mount only", "placeholder": true,
    "diagonalIn": 27.6, "resolution": [2560, 2880], "activeWidthMm": 465.7, "activeHeightMm": 524.0, "curveRadiusMm": null,
    "bezelMm": {"top": 8, "right": 8, "bottom": 8, "left": 8}, "outerWidthMm": 481.7, "outerHeightMm": 540.0, "bodyDepthMm": 45, "bodyColor": "#1b1b1d",
    "stand": null }
]
```

## Scene, desk and camera

Everything in the scene is drawn at true relative scale.

### Desk and monitors

- **SCENE-1:** The desk is a rectangle, 800–2,400 mm wide (default 1,600) and 500–1,000 mm deep (default 750), adjustable in 10 mm steps.
- **SCENE-2:** Resizing the desk keeps it centered on the origin and never moves a monitor.
- **SCENE-3:** Draw the bezels and active area as separate surfaces, so each monitor’s chin is visibly its real size. The edge between them must be visible even when the screen is off.
- **SCENE-4:** Curved monitors follow their curve radius. Use the catalog’s body color.
- **SCENE-5:** Draw stands as a flat base in the catalog’s dimensions plus a column up to the back of the body. The column changes length with the height setting.
- **SCENE-6:** Mounted monitors show a small plate on the back and no arm.
- **SCENE-7:** With no layout loaded, show the empty desk and a short prompt to add a monitor.

### Camera

- **CAM-1:** Dragging empty space orbits, the wheel or a pinch zooms, and a right-button or two-finger drag pans. Dragging a monitor never moves the camera.
- **CAM-2:** Limit orbit to 70° either side of straight ahead and 0–85° above the desk, so dragging stays predictable. Panning can’t lose the desk from view.
- **CAM-3:** Provide the presets below. Moving between them takes 400 ms or less, and is instant when the browser asks for reduced motion.

| Preset | View |
| --- | --- |
| Perspective (default) | Slightly above and to one side, framing the desk and all monitors |
| Front | Straight ahead, level with the monitors |
| Top | 85° above the desk |
| Seated | From eye height: 450 mm above the desk and 150 mm in front of its front edge, looking at the center of the layout |
| Fit | Keeps the current direction and frames the desk and all monitors |

## Placing and moving monitors

Movement is guided: dragging handles left, right, up and down. Stand height, depth, angle and tilt have their own controls.

### Adding and selecting

- **MOVE-1:** A layout holds up to 8 monitors. At 8, disable adding and say why.
- **MOVE-2:** The first monitor is placed at x = 0, with its front face 240 mm in front of the desk’s back edge. Each later one is placed at angle 0, with its left side edge touching the right side edge of the right-most monitor. If that passes the position limit in MOVE-9, use the left side of the left-most monitor. If that also passes it, place the monitor at the limit and let the overlap warning show.
- **MOVE-3:** A new monitor starts on its stand, halfway up the height range. If it has no stand, it starts mounted with its center 400 mm above the desk. It becomes the selected monitor.
- **MOVE-4:** Clicking a monitor selects it. Clicking empty space or pressing Escape clears the selection. A pointer movement under 4 px counts as a click, not a drag.
- **MOVE-5:** Duplicating copies every setting except position, which follows MOVE-2. Deleting removes the selected monitor.
- **MOVE-6:** Undo and redo cover at least 50 steps and every layout change, including the desk and screen content. One drag is one step. Camera moves aren’t included.

### Dragging

- **MOVE-7:** Dragging never changes depth, except when a snap sets z. On a stand, a monitor moves left and right. Mounted, it also moves up and down, unless the camera is more than 60° above the desk when the drag starts.
- **MOVE-8:** The monitor follows the pointer in the directions it can move, except while snapped.
- **MOVE-9:** Positions stay within x ±2,000 mm and z ±600 mm. No part of the body goes below the desk surface or higher than 1,800 mm above it. A drag stops at the limit.

* **MOVE-19:** Change depth with the W and S keys or the front-to-back slider in the side panel. Both work for stands and mounts. While a monitor is selected, show the depth keys as a short hint in the scene.

### Stand or mount

- **MOVE-10:** Each monitor can switch between Stand and Mount. If `stand` is `null`, disable Stand and explain that the monitor has no stand.
- **MOVE-11:** Switching to Mount changes nothing about the monitor’s position. Switching to Stand moves height, tilt and orientation to the nearest values the stand allows, and a message says what changed.
- **MOVE-12:** On a stand, the front face’s center can sit between `minTopMm` − half the outer height and `maxTopMm` − half the outer height. The same range applies in portrait.
- **MOVE-13:** Mounted monitors have no height range or reach limit beyond MOVE-9.

### Angle, tilt and orientation

- **MOVE-14:** Angle runs from 90° left to 90° right in 1° steps, through a handle in the scene and a slider. A monitor on a stand turns with its base around the base’s center. A mounted monitor turns around the center of its front face.
- **MOVE-15:** If exactly one side edge touches another monitor’s side edge (within 1 mm), changing the angle turns the selected monitor around that shared edge instead. This keeps wrap-around layouts joined. Calculate from the position at the start of the change, so rounding errors don’t build up.
- **MOVE-16:** Tilt follows the stand’s limits, or ±30° when mounted.
- **MOVE-17:** A rotate button turns the monitor clockwise to the next allowed orientation. Mounted monitors allow 0, 90, 180 and 270. Stands allow 0, 90 and 270 when `canPivot` is true, otherwise only 0.
- **MOVE-18:** If rotating would push the body below the desk surface, raise it until it clears and say so. If the stand can’t go high enough, don’t rotate, and give the reason.

### Snapping

- **SNAP-1:** Snapping is on by default, with a toolbar toggle. Holding Alt (Option on a Mac) turns it off during a drag.
- **SNAP-2:** A target applies when it is within 10 screen pixels and 40 mm of the dragged monitor.
- **SNAP-3:** Use the closest target in range. Break ties in the order of the table. One horizontal and one vertical snap can apply together.
- **SNAP-4:** While a snap is active, show a guide line and a short label, such as “Screen tops aligned”.
- **SNAP-5:** The stand height slider also snaps to the height targets.
- **SNAP-6:** Calculate edges as if tilt were 0. For a curved monitor in portrait, use the edges of its bounding box.

| Target | Applies to | Result |
| --- | --- | --- |
| Side edge to side edge | All, when the bodies overlap in height | Sets x and z so the two front edges meet, even at different angles and even when the drag itself is only left and right |
| Top edge to bottom edge | Mounted, when angles match within 1° and the bodies overlap in width | Sets y so the edges meet, and z to match |
| Active area top, bottom or center | All; stands within their height range | Sets y so the screens line up, whatever their bezels |
| Body centers | All | Sets x so one monitor is centered above or below another |
| Desk center | All | Sets x to 0 |

### Overlap and support warnings

- **WARN-1:** Warn when a monitor’s body or stand intersects another monitor’s body or stand by more than 1 mm. Touching isn’t overlap.
- **WARN-2:** Never block or undo a move because of overlap.
- **WARN-3:** Test with rotated boxes, not axis-aligned ones. Split a curved body into at least 12 segments along its curve.
- **WARN-4:** Outline the overlapping monitors in the scene and name both in a warnings list. Selecting a warning selects the first monitor and brings both into view. Update during drags.
- **WARN-5:** Warn when any part of a stand’s base is past the desk’s edge, with the distance and side: “Stand is 45 mm past the left edge of the desk.”
- **WARN-6:** A body that extends past the side of the desk is not a warning. Report it as overhang in the measurements.

## Measurements

Measurements update live while a monitor is being dragged. Calculate them from the layout data, never from the rendered scene.

| Measurement | Definition |
| --- | --- |
| Overall width | Distance along x from the left-most to the right-most point of all bodies, including body depth |
| Overall height | Desk surface to the highest point of any body |
| Overhang, left and right | How far the bodies extend past each side of the desk. Hide it when zero. |
| Height off the desk | Desk surface to the lowest point of the selected body |
| Body gap | Shortest distance between the facing edges of two neighbors. Zero when joined. |
| Screen gap | Body gap plus the two facing bezels: the break someone sees in the picture |

- **MEAS-1:** Two monitors are side-by-side neighbors when their bodies overlap in height by at least 50 mm, their facing side edges are within 500 mm, and no other monitor is between them. The same rule applies to stacked monitors, using top and bottom edges and overlap in width.
- **MEAS-2:** Facing bezels follow orientation. A monitor rotated to 180 puts its chin on top.
- **MEAS-3:** If two neighbors overlap, show “Overlapping” instead of a gap.
- **MEAS-4:** Show inches or centimeters, both to one decimal place. Default to inches when the browser’s region is the United States, otherwise centimeters.
- **MEAS-5:** A toolbar toggle shows dimension lines in the scene for overall width, overall height and all gaps. It is off by default. The same numbers are always in the side panel.
- **MEAS-6:** Dimension labels face the camera and stay at least 12 px tall at any zoom.

## Screen content

Every screen shows one item from a built-in set, so a shared layout looks the same to everyone.

- **CONT-1:** Include eight items: three wallpapers, a code editor, a spreadsheet, a web page, Identify and Off. Identify shows the monitor’s number, name and resolution. The first wallpaper is the default.
- **CONT-2:** Use original or openly licensed artwork, with no real product names or logos. Bundle it with the app.
- **CONT-3:** Wallpapers fill the active area, cropped from the center and never stretched.
- **CONT-4:** Lay out the code editor, spreadsheet and web page at 0.25 mm per pixel on every monitor. A larger monitor then shows more content, not bigger content.
- **CONT-5:** Content is upright in every orientation, follows the curve on curved monitors and never covers the bezels.
- **CONT-6:** Content is chosen per monitor, with an “Apply to all” button.
- **CONT-7:** Every item has a permanent ID, because share links store it.

## Share link and image export

The whole layout is stored in the link, so sharing needs no server.

### Share link

- **SHARE-1:** Store the layout in the part of the URL after `#`, with a format version number.
- **SHARE-2:** Include the desk’s width and depth and, for each monitor, its catalog ID, stand or mount, position, angle, tilt, orientation and screen content.
- **SHARE-3:** Leave out the camera, selection, units and toggles. A shared layout opens in the Perspective view.
- **SHARE-4:** Opening a link must restore every stored value exactly.
- **SHARE-5:** A link to a layout with 8 monitors is at most 2,000 characters.
- **SHARE-6:** Update the address bar within 1 second of a change without adding browser history entries. Refreshing the page then keeps the layout.
- **SHARE-7:** A “Copy link” button copies the address and confirms it. If the clipboard isn’t available, show the link in a selectable field.
- **SHARE-8:** Treat every link as untrusted input. Read it as data only, and never run it or insert it into the page as HTML.
- **SHARE-9:** If a link loads with problems, keep the original address until the user makes a change.

| Problem with a link | Result |
| --- | --- |
| Unknown monitor ID | Skip that monitor, load the rest, and say how many were skipped |
| Unknown content ID | Use the default wallpaper |
| Value outside its limits | Move it to the nearest allowed value |
| More than 8 monitors | Load the first 8 and say so |
| Unreadable, or from a newer format version | Show the empty desk and say the link couldn’t be opened |

### Image export

- **IMG-1:** Download a PNG of the current camera view, 2,560 px wide, in the scene’s aspect ratio. The size doesn’t depend on the user’s display.
- **IMG-2:** Leave out selection outlines, handles, guide lines, warnings and controls. Include dimension lines only when they are turned on.
- **IMG-3:** Name the file `monitor-layout-YYYY-MM-DD.png`, using the user’s local date.

## Interface, keyboard and error states

The interface has four areas around the 3D scene. Visual style is up to the implementer.

| Area | Contents |
| --- | --- |
| Catalog, left | Every monitor, sorted by diagonal, with name, resolution, flat or curved, and an Add button. A text search covers name, size and resolution. |
| Scene, center | The desk, the monitors and the angle handle for the selected monitor |
| Side panel, right, with a monitor selected | Name and outer size, Stand or Mount, height, front-to-back position, angle, tilt, rotate, screen content, gaps to neighbors, duplicate, delete |
| Side panel, right, with nothing selected | List of monitors in the layout, desk width and depth, overall measurements, warnings |
| Toolbar, top | Undo, redo, camera presets, snapping, dimension lines, units, copy link, export image |

- **UI-1:** Height, front-to-back position, angle, tilt and desk size use sliders that show the current value. There are no typed number fields.
- **UI-2:** Selecting a monitor in the layout list selects it in the scene, and the reverse.
- **UI-3:** A disabled control says why it is disabled.
- **UI-4:** Warnings stay visible while a monitor is selected, at least as a count that opens the list.

### Keyboard and accessibility

| Key | Action on the selected monitor |
| --- | --- |
| Left, Right | Move 10 mm sideways |
| Up, Down | Raise or lower 10 mm, within the stand’s range |
| W, S | Move 10 mm away from or toward the viewer |
| Shift with any key above | Move 1 mm instead |
| `[` and `]` | Turn 1° left or right |
| R | Rotate to the next orientation |
| Ctrl+D (Cmd+D on a Mac) | Duplicate, in place of the browser’s bookmark shortcut |
| Delete or Backspace | Delete |
| Ctrl+Z, Ctrl+Shift+Z (Cmd on a Mac) | Undo, redo |

- **KEY-1:** Shortcuts work when the scene is focused, never while the user is typing in the search field.
- **KEY-2:** Every action must be possible without dragging. All controls are reachable by keyboard, have a visible focus state and have a text label for screen readers.
- **KEY-3:** Announce new warnings to screen readers. Don’t rely on color alone to show a warning.
- **KEY-4:** Text contrast is at least 4.5:1.

### Loading, errors and small screens

- **STATE-1:** Show a loading state until the scene can be used.
- **STATE-2:** If the catalog fails to load, say so and offer a retry.
- **STATE-3:** If the browser can’t display 3D graphics, say so in place of the scene.
- **STATE-4:** Below 1,024 px wide, the layout is view-only: camera and measurements work, editing doesn’t, and a message says to use a larger screen.

## Performance and technical constraints

The implementer chooses the language, framework and 3D library, within these limits.

- **TECH-1:** Record the chosen stack in the README, with a one-line reason for each main choice and the commands to run, test and build.
- **TECH-2:** The build output is static files that work on any static host. The app makes no requests to other domains, including for fonts.
- **TECH-3:** Support the latest two major versions of Chrome, Edge, Firefox and Safari on desktop.
- **TECH-4:** Keep catalog validation, placement, snapping, overlap, measurements and link encoding as plain functions that run without the 3D renderer. Unit tests call them directly.
- **PERF-1:** Dragging stays at 50 frames per second or better with 8 monitors, three of them curved, in a 1920 × 1080 scene on a laptop with integrated graphics.
- **PERF-2:** The app is usable within 3 seconds on a 20 Mbps connection, with a total download of 3 MB or less, compressed.
- **PERF-3:** Stop drawing frames when nothing is changing.

## Build order and acceptance tests

Build in this order. Each step ends with a working app and passing tests before the next one starts.

1. Catalog, validation and the plain functions in TECH-4, with unit tests.
2. The scene: desk, all 10 monitors drawn from data, camera and presets.
3. Adding, selecting, dragging, movement keys, side panel controls, undo and redo. Then stop so the product owner can test movement by hand.
4. Snapping, warnings and measurements.
5. Screen content, share link and image export.
6. Remaining shortcuts, accessibility, error states, small screens and performance.

Version 1 is done when every test below passes. Automate T1–T13. Measured values may differ by 0.2 mm.

| Test | Do this | Expected result | Covers |
| --- | --- | --- | --- |
| T1 | Load the starter catalog, then change one `outerHeightMm` by 10 | All 10 load. After the change, that one is left out with a logged reason and 9 load. | DATA-3, DATA-4 |
| T2 | Draw each starter monitor | Width and height match the catalog’s outer dimensions | DATA-5 to DATA-7 |
| T3 | Join two 27-inch QHD monitors side by side at angle 0 | Overall width 1,223.4 mm, body gap 0, screen gap 14.0 mm, no overlap warning | SNAP-2, MEAS-1 |
| T4 | Join three 27-inch QHD monitors in a row, then turn the outer two 30° inward | Shared edges stay joined. Overall width 1,721.2 mm, no overlap warning. | MOVE-15 |
| T5 | From T4, turn the right-hand monitor to 30° outward | An overlap warning names it and the center monitor. Both can still be moved. | WARN-1, WARN-2 |
| T6 | Join the 27-inch QHD to the left of the thick-chin 27-inch | Screen gap 19.0 mm. Rotate is disabled for the thick-chin monitor on its stand, with a reason. | MOVE-17, UI-3 |
| T7 | Put the 32-inch 4K on its stand at the lowest height and rotate it | Center height rises from about 251.9 to 356.7 mm, with a message | MOVE-18 |
| T8 | Add the 28-inch 16:18 | It starts mounted, 400 mm above the desk at its center. Stand is disabled, with a reason. | MOVE-3, MOVE-10 |
| T9 | Mount two 27-inch QHD monitors and snap one above the other, then rotate the upper one to 180 | Screen gap is 19.0 mm, then 14.0 mm | MEAS-2 |
| T10 | Center the 49-inch on a 1,000 mm wide desk | Overhang is 72.1 mm on each side, with no stand warning | WARN-5, WARN-6 |
| T11 | Slide a monitor’s stand past the left edge of the desk | A stand warning gives the distance and side | WARN-5 |
| T12 | Build an 8-monitor layout using stands, mounts, angles and all four orientations. Encode it, then decode it. | Every value matches exactly, and the link is at most 2,000 characters | SHARE-4, SHARE-5 |
| T13 | Decode one link for each row of the link problem table | Each gives the listed result, with no crash | SHARE-8, SHARE-9 |
| T14 | Export an image with a monitor selected and dimension lines off, then on | Both are 2,560 px wide with no outlines or handles. Only the second has dimension lines. | IMG-1, IMG-2 |
| T15 | Using only the keyboard, add two monitors, move and angle one, and copy the link | All steps can be completed | KEY-2 |
| T16 | Load a catalog of 100 entries and search it | Results update without a visible delay | DATA-8 |
| T17 | Drag a monitor in the PERF-1 layout | The frame rate stays at or above the target | PERF-1 |
| T18 | With snapping off, drag a mounted monitor and one on a stand in the Perspective, Front and Top views. Then press W and S. | Dragging never changes z. Each key press changes it by 10 mm. | MOVE-7, MOVE-19 |

## Assumptions to confirm

These choices fill gaps in the original request. Build to them unless the product owner changes them.

- The 10 starter monitors are generic sizes, not real models.
- A layout holds at most 8 monitors.
- Desk depth is adjustable as well as width, because the scene is 3D.
- The camera can’t go behind the desk.
- The address bar updates as the layout changes, so a refresh keeps the work. There is no separate autosave.
- Screens narrower than 1,024 px are view-only.
- A Seated camera preset shows the layout from about where someone would sit.
- Mounted monitors can go anywhere within the position limits. The app doesn’t check whether a real monitor arm could reach.
