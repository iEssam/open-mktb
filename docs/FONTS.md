# Local fonts

The default `open` profile works immediately. Next.js serves Geist for Latin text and IBM Plex Sans Arabic for Arabic glyphs, including mixed-language labels, from the application's own origin. Both body and display styles use this stack. The language setting still controls reading direction. The app makes no font requests to a CDN.

Geist uses variable weights 100–900. The Arabic files cover 300, 400, 500, 600 and 700. Heavier Arabic requests use the closest available face. The existing display swash, no-swash rules and Kashida helper remain in place. Individual glyphs and decorative alternates depend on the selected face. See [attribution and licenses](../THIRD-PARTY.md#bundled-fonts).

## Optional licensed Thmanyah fonts

Use only files you are licensed to self-host and serve to browsers. MKTB supplies no proprietary font binaries or rights to them. Keep licensed files out of public forks, shared images and release archives. Browser clients receive web fonts, so confirm your license permits that use.

1. Before installation, place your own WOFF2 files in `app/fonts/` with the exact case and names below.

| Role | Files in weight order | CSS weights |
| --- | --- | --- |
| Sans | `thmanyahsans-Light.woff2`, `thmanyahsans-Regular.woff2`, `thmanyahsans-Medium.woff2`, `thmanyahsans-Bold.woff2`, `thmanyahsans-Black.woff2` | 300, 400, 500, 700, 900 |
| Serif Display | `thmanyahserifdisplay-Regular.woff2`, `thmanyahserifdisplay-Medium.woff2`, `thmanyahserifdisplay-Bold.woff2`, `thmanyahserifdisplay-Black.woff2` | 400, 500, 700, 900 |

2. From the project root, use Node.js 22.12 or later to select the build profile. No npm install is needed for this selector.

```sh
node scripts/set-fonts.mjs thmanyah
```

The selector checks the referenced files before updating the `@mktb/fonts` path in `tsconfig.json`. To restore the default, run `node scripts/set-fonts.mjs open`. No component or typography logic changes are needed. Only the selected module enters the Next.js bundle. Keep your selection local.

3. Run `./mktb setup` on a fresh installation. For an existing instance, **make a verified backup on the original configuration first**, save the original source and fonts securely, then select the profile in the new release and run `./mktb update`. Font files and configuration affect release fingerprints. Retain the exact files for every release you may restore. Reapply the choice before building future updates. Never change build inputs during a backup or restore.

4. Check Arabic and English after rebuilding. Verify the login page on a phone and desktop and inspect mixed text and diacritics. Confirm the expected local font files in the browser's network panel.
