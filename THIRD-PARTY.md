# Third-party materials

The MKTB license excludes third-party components. Preserve their own notices and terms. The source archive includes the following font files. Other npm dependencies and Docker base and service images are obtained by the operator during setup.

## Bundled fonts

- [Geist Sans](https://vercel.com/font#get) variable WOFF2 from [geist 1.10.0](https://www.npmjs.com/package/geist/v/1.10.0), `dist/fonts/geist-sans/Geist-Variable.woff2`. Copyright (c) 2023 Vercel, in collaboration with basement.studio. The font metadata also credits Copyright 2024 The Geist Project Authors. See the [complete Geist SIL Open Font License 1.1](app/fonts/geist/OFL.txt).
- [IBM Plex Sans Arabic](https://fontsource.org/fonts/ibm-plex-sans-arabic/use), Arabic normal WOFF2 weights 300–700 from [Fontsource 5.3.1](https://www.npmjs.com/package/@fontsource/ibm-plex-sans-arabic/v/5.3.1). Copyright 2019 IBM Corp. All rights reserved. See the [complete IBM Plex Sans Arabic SIL Open Font License 1.1](app/fonts/ibm-plex-sans-arabic/OFL.txt) and [IBM's reserved name notice for Plex](https://github.com/IBM/plex/blob/master/LICENSE.txt).

The WOFF2 files are unchanged from those packages. When redistributing them, keep the copyright notices and both license files with the fonts. The fonts remain under the [SIL Open Font License 1.1](https://openfontlicense.org/open-font-license-official-text/). Do not sell them by themselves. Respect reserved font names when modifying fonts. No Thmanyah files are supplied. See [font selection](docs/FONTS.md).

## Avatars

The interface uses [Shapes](https://www.dicebear.com/styles/shapes/) and workspace badges use [Planets](https://www.dicebear.com/styles/planets/). Both are by DiceBear. Their individual definitions in the locked styles package identify [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The styles package contains other designs with different terms. Its package-level license file covers those separately.

## Review the installed packages

After `npm ci`, run `npm run notices` in a disposable copy. The operator and application images include both generated files under `/office/`.

- `THIRD-PARTY-NOTICES.txt` collects the notice and license text supplied by installed npm packages, including nested notices and the two avatar credits.
- `NOTICE-REVIEW.json` maps packages to files and hashes. Check `missing` for packages that need a manual review. Check `absentOptional` for packages absent on this platform.

The inventory includes development and build tools, even when only part of the dependency tree reaches the running app. Review it on every supported build platform. Check missing texts, bundled code, attribution and source delivery requirements before distribution. Review the operating system, base images, Supabase services and gateway separately. These files do not establish permission to distribute a release.
