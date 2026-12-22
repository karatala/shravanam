# Public Assets

## Purpose

- Owns the PWA manifest and runtime icons. scripts/build-web.js generates the shell worker through @karatala/karatala-ts/offline-shell; its implementation is not duplicated here.

## Local Contracts

- Manifest paths stay relative. Do not set a Rachana hosting path or file association.
- The worker caches only listed shell assets. Its cache namespace includes the application name and registration scope.
- Activate updates after old clients close. Delete only older shell caches with the same prefix.
- `icons/shravanam.svg` is the Shravanam design; the PNG icons and the Android icons in `native/android/app-res` come from it. When this design changes, update all of them.
- Keep this instruction file out of published output.

## Work Guidance

## Verification

- `LOCAL_OFFLINE.md` owns the manual cache checks, which run only when requested.

## Child DOX Index
