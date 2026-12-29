# Monitor arranger

Pick monitors, arrange them on a to-scale 3D desk, and share the result. It is a static site with no backend or database.

## Commands

| Command | What it does |
| --- | --- |
| `npm install` | Install dependencies |
| `npm run dev` | Run locally |
| `npm test` | Run the unit and acceptance tests |
| `npm run build` | Type-check and build static files into `dist/` |
| `npm run preview` | Serve the built files |

## Stack

- **TypeScript:** catches mistakes in units and layout data before they reach the scene.
- **three.js:** draws the scene, with direct control over when a frame is drawn.
- **React:** builds the panels and toolbar. The 3D scene updates outside React.
- **Vite:** builds plain static files with relative paths, so the site works at any URL.
- **Vitest:** runs the tests without a browser.

## Structure

- `public/catalog.json`: the monitor catalog. To add a monitor, add an entry. IDs are permanent because share links use them.
- `src/core/`: catalog checks, geometry, placement, snapping, overlap, measurements and links. Plain functions, with no 3D or interface code.
- `src/state/`: the layout, selection, undo and redo.
- `src/scene/`: the 3D scene, camera and dragging.
- `src/ui/`: panels, toolbar and shortcuts.

## Hosting on GitHub Pages

`.github/workflows/deploy.yml` tests, builds and deploys every push to `main`. In the repository, set **Settings → Pages → Source** to **GitHub Actions**.

## Where the requirements left a choice

- A 180° monitor switched to its stand goes to 0°, because 90° and 270° are equally near.
- The Seated view may look past the orbit limits when monitors sit above eye height. The limits apply again on the next orbit.
- If two snaps need different depths, the closer one wins.
- Curved bodies use 24 segments in overlap checks. With 12, the 49-inch curve would be off by more than the 1 mm warning threshold.
- Duplicating keeps the height as well as the other settings.
- A turn that would pass a position limit stops at the last angle that fits.
