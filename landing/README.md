# Span landing page

This static site has a separate Vite root, build and preview. It uses the repository's dependency lockfile and
imports Workspace styles, controls and artwork. It does not start the app, connect to storage or proxy API calls.

From the repository root, use Node 24 or newer and run `npm ci` once. Then run

- `npm --prefix landing run dev` for the site and `/?gallery` for the shader gallery.
- `npm --prefix landing run build` to type-check and generate the standalone site in `landing/dist/`.
- `npm --prefix landing run preview` to serve that build on loopback.
- `npm --prefix landing test` to check the build in a temporary preview with Chrome installed.

Use only example data for product screenshots. The current captures use the synthetic EM workspace at
1320 × 810 and 1.5× pixel density. They show Home, Knowledge, Software factory and Infrastructure topology.

The page adapts the free Illos Bar field and Shield feature. The footer applies the shader to Span’s own mark and Inter lettering. The development gallery also includes the Hero section streams and Launch band.
See [Illos-LICENSE.txt](Illos-LICENSE.txt) for registry sources, terms and notices.

The workspace tiles, four-stage agent example and delivery chart use local example data and free Illos art. The layouts and interactions were independently implemented from public demos. No Pro source or preview assets are bundled.
