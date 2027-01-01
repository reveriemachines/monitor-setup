# Monitor arranger

Pick monitors, arrange them on a to-scale 3D desk, and share the result. It is a static site with no backend or database.

## Commands

| Command | What it does |
| --- | --- |
| `npm install` | Install dependencies |
| `npm run dev` | Run locally |
| `npm test` | Run the unit and acceptance tests |
| `npm run test:browser` | Run the browser tests. Needs Chrome installed. |
| `npm run build` | Type-check and build static files into `dist/` |
| `npm run preview` | Serve the built files |

## Stack

- **TypeScript:** catches mistakes in units and layout data before they reach the scene.
- **three.js:** draws the scene, with direct control over when a frame is drawn.
- **React:** builds the panels and toolbar. The 3D scene updates outside React.
- **Vite:** builds plain static files with relative paths, so the site works at any URL.
- **Vitest:** runs the unit tests without a browser.
- **Playwright:** tests dragging, links, images and error states in a real browser.

## Structure

- `public/catalog.json`: the monitor catalog. To add a monitor, add an entry, with a `brand` so the filter finds it. IDs are permanent because share links use them. For a real model, set `placeholder` to `false`, list any unpublished parts in `estimated`, and record the source in `docs/monitor-sources.md`.
  - **VESA rule:** every real monitor needs a `vesa` entry with its mounting pattern and a link to the maker's own page that states it. Never guess it or take it from a shop or review. If the maker doesn't state it, don't add the monitor. The app leaves out real monitors without this entry, and the tests reject links outside the maker's site.
  - **Weight rule:** every real monitor needs a `weight` entry, with and without the stand, and a link to the maker's own page. Use `null` for a figure the maker doesn't publish. Never guess it.
- `src/core/`: catalog checks, geometry, placement, snapping, overlap, measurements and links. Plain functions, with no 3D or interface code.
- `src/state/`: the layout, selection, undo, redo and the address bar.
- `src/scene/`: the 3D scene, room, camera, dragging, screen content, catalog pictures and image export.
- `src/ui/`: panels, toolbar and shortcuts.

## Interface

- **Layout:** the scene fills the window. The catalog, toolbar and side panel float over it. Camera views, "bring into view" and exported images use only the part no panel covers.
- **Look:** it follows the Brainwave 2 design kit, rewritten in `src/ui/style.css`. None of the kit's code, icons or images are included.
- **Menus:** Room, Brand and Screen content are the browser's own menus. Browsers that can't style them show their normal list instead.

## Desk arms

Each monitor can sit on its stand, on an arm, or on a plain mount with nothing visible holding it. The arm is generic: it isn't modeled on a product, and the app doesn't check whether a real arm would carry the monitor. It clamps to the back edge of the desk, its post is as tall as needed, and it follows the monitor as it moves. The arm's length and clamp position can be changed, and the monitor stops where the arm ends. Two monitors can share one clamp and post with "Share arm with": each keeps its own arm length and height. Taking either one off the arm, or deleting it, leaves the other on a single arm. The math is in `src/core/arm.ts`.

Overlap warnings include mounting plates, the clamp above the desk, posts, links and joints. The check uses boxes for the links and 12-sided approximations for round parts. For two arms sharing a post, it ignores contact among their clamps, posts, collars and lower links. When only plates or arms touch, the gap between the screens is still shown. Check clearances on real hardware, especially around the shared joint and under the desk.

## Rooms and pictures

- **Desk top:** oak, walnut, white, black, marble or concrete, chosen under Desk when no monitor is selected. It is part of the layout, so undo and links include it. Older links open with oak.
- **Rooms:** the desk stands in one of three backdrops: white walls with a window on the left, light concrete walls, or a wood slat wall. All have wood floors. Each is 5.4 × 4.6 m with a 2.8 m ceiling. A room appears in exported images but isn't part of the layout, so links and undo leave it out. The browser remembers the last one used.
- **Catalog pictures:** each is drawn in the browser from the monitor's own 3D model, so a new catalog entry gets one automatically. Makers' photos are copyrighted and aren't included.

## Finding a monitor

Text search covers brand, name, size, resolution and VESA pattern, such as `vesa 75x75`. The filters below it narrow the list by brand, diagonal, screen width and screen height. Width and height are the visible screen, not the outer case, and use the unit chosen in the toolbar. Diagonals also match their rounded size, so 27 finds 26.5-inch screens.

## Hosting on GitHub Pages

`.github/workflows/deploy.yml` tests and builds every push to `main`. It deploys once Pages is turned on: in the repository, set **Settings → Pages → Source** to **GitHub Actions**, then push or run the workflow again.

## Where the requirements left a choice

- Bodies have a thin edge and a raised back instead of one thick block. This changes test T4: its overall width is 1,686.2 mm instead of 1,721.2 mm, because the back corners no longer stick out as far. An optional `back` entry in the catalog sets a model's real shape.
- A 180° monitor switched to its stand goes to 0°, because 90° and 270° are equally near.
- The Seated view may look past the orbit limits when monitors sit above eye height. The limits apply again on the next orbit.
- If two snaps need different depths, the closer one wins.
- Curved bodies use 24 segments in overlap checks. With 12, the 49-inch curve would be off by more than the 1 mm warning threshold.
- The requirements rule out analytics. The owner later chose Vercel Web Analytics for the Vercel site. It counts page views, never sends the layout in the address, and is left out of every other build.
- Desk arms and weights aren't in the requirements. In links, an arm replaces the `s` or `m` of a monitor with `a<length>x<clamp position>`, plus `w<number>` naming the monitor it shares a post with, so older links open unchanged.
- Dragging a monitor on a stand never changes its height, so height snaps apply to its height slider and to dragging mounted monitors.
- Arrow keys and typed values move the height past a snap. Only dragging the slider snaps.
- Every slider's number can be clicked to type an exact value. This replaces UI-1's "no typed number fields". Enter applies it, Escape cancels, and a value past the slider's end stops at that end. Negative means back, left or down, and `8 back` or `30 cm` also work.
- Desk size is kept to the millimeter, so typed sizes stay exact. Its sliders still move in 10 mm steps (SCENE-1).
- The desk goes up to 3,000 × 1,200 mm, the size of a large dining table, instead of 2,400 × 1,000 mm (SCENE-1).
- The Seated view uses a wider lens than the other views.
- With nothing selected, the arrow keys turn the camera and Shift with an arrow key pans. Plus and minus zoom at any time.
- Duplicating keeps the height as well as the other settings.
- A turn that would pass a position limit stops at the last angle that fits.
