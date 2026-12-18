/**
 * Web (interface) updates are shelved: the application never checks, downloads or applies one, and shows no settings for it.
 * Reason: an update is checked only against a SHA-256 from the same GitHub release. Turn this on only after updates are signed with a key kept outside GitHub.
 * To restore, set true here and bring back the two commented steps of the android job in .github/workflows/build.yml. See src/AGENTS.md for the full list.
 */
export const WEB_UPDATES_ENABLED: boolean = false;