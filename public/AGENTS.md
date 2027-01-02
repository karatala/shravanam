# Public Assets

## Purpose

- Owns the PWA manifest and runtime icons. scripts/build-web.js generates the shell worker through @karatala/karatala-ts/offline-shell; its implementation is not duplicated here.

## Local Contracts

- Manifest paths stay relative. Do not set a Rachana hosting path or file association.
- The worker caches only listed shell assets. Its cache namespace includes the application name and registration scope.
- Activate updates after old clients close. Delete only older shell caches with the same prefix.
- The Shravanam design is `assets/app.svg` in the repository root, outside the published files. `bun run icons` makes the PNG files in `icons/` from it; `app-icons.json` lists them and `vendor/shared/docs/APP_ICONS.md` describes the format and the common names. Do not edit these PNG files by hand. The Android icons in `native/android` are not made by this command: when the design changes, update them too.
- Keep this instruction file out of published output.

## Work Guidance

## Verification

- `LOCAL_OFFLINE.md` owns the manual cache checks, which run only when requested.

## Child DOX Index
