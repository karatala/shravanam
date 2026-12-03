# DOX framework

- DOX is highly performant AGENTS.md hierarchy installed here
- Agent must follow DOX instructions across any edits

## Core Contract

- AGENTS.md files are binding work contracts for their subtrees
- Work products, source materials, instructions, records, assets, and durable docs must stay understandable from the nearest applicable AGENTS.md plus every parent AGENTS.md above it

## Read Before Editing

1. Read the root AGENTS.md
2. Identify every file or folder you expect to touch
3. Walk from the repository root to each target path
4. Read every AGENTS.md found along each route
5. If a parent AGENTS.md lists a child AGENTS.md whose scope contains the path, read that child and continue from there
6. Use the nearest AGENTS.md as the local contract and parent docs for repo-wide rules
7. If docs conflict, the closer doc controls local work details, but no child doc may weaken DOX

Do not rely on memory. Re-read the applicable DOX chain in the current session before editing.

## Update After Editing

Every meaningful change requires a DOX pass before the task is done.

Update the closest owning AGENTS.md when a change affects:

- purpose, scope, ownership, or responsibilities
- durable structure, contracts, workflows, or operating rules
- required inputs, outputs, permissions, constraints, side effects, or artifacts
- user preferences about behavior, communication, process, organization, or quality
- AGENTS.md creation, deletion, move, rename, or index contents

Update parent docs when parent-level structure, ownership, workflow, or child index changes. Update child docs when parent changes alter local rules. Remove stale or contradictory text immediately. Small edits that do not change behavior or contracts may leave docs unchanged, but the DOX pass still must happen.

## Hierarchy

- Root AGENTS.md is the DOX rail: project-wide instructions, global preferences, durable workflow rules, and the top-level Child DOX Index
- Child AGENTS.md files own domain-specific instructions and their own Child DOX Index
- Each parent explains what its direct children cover and what stays owned by the parent
- The closer a doc is to the work, the more specific and practical it must be

## Child Doc Shape

- Create a child AGENTS.md when a folder becomes a durable boundary with its own purpose, rules, responsibilities, workflow, materials, or quality standards
- Work Guidance must reflect the current standards of the project or user instructions; if there are no specific standards or instructions yet, leave it empty
- Verification must reflect an existing check; if no verification framework exists yet, leave it empty and update it when one exists

Default section order:
- Purpose
- Ownership
- Local Contracts
- Work Guidance
- Verification
- Child DOX Index

## Style

- Keep docs concise, current, and operational
- Document stable contracts, not diary entries
- Put broad rules in parent docs and concrete details in child docs
- Prefer direct bullets with explicit names
- Do not duplicate rules across many files unless each scope needs a local version
- Delete stale notes instead of explaining history
- Trim obvious statements, repeated rules, misplaced detail, and warnings for risks that no longer exist

## Closeout

1. Re-check changed paths against the DOX chain
2. Update nearest owning docs and any affected parents or children
3. Refresh every affected Child DOX Index
4. Remove stale or contradictory text
5. Run existing verification when relevant
6. Report any docs intentionally left unchanged and why

## User Preferences

- Commit completed requested work without another confirmation. Do not push changes. Keep unrelated local edits out of commits unless the user explicitly includes them.

- Prioritize working application changes over extended diagnostic studies. Run the checks needed for the implementation; expand measurement work only to resolve a concrete blocker.
- Complete related implementation and checks in larger work iterations. Report one result for the full block.

- Sound listening examples may omit clicks when the instrument rhythm is clear. Otherwise use only very quiet steady clicks from a separate instrument, including through rests and instrument changes. Clicks must not compete with the sound being checked. This rule applies to diagnostic examples, not automatic changes to project music.

- Do not send screenshots unless the user requests them. Keep sound diagnostics plain; do not add decorative animation or unrelated graphics. Generate diagnostic UI load without visible effects.
- Keep project diagnostic scripts under the repository `./tmp` directory. Do not put them in system temporary directories.
- Bound diagnostic child-process lifetimes and wait for exit. On timeout, failure or cancellation, terminate only the processes owned by that diagnostic run and wait for cleanup. For standalone Java probes, copy project build JARs into the run's private tmp folder before loading them; do not hold live Gradle outputs on the classpath. Before handoff, verify that no diagnostic child still holds build artifacts.
- Do not use `crypto.randomUUID()` in this project. Use stable model IDs or deterministic local sequences owned by the relevant subsystem.

When the user requests a durable behavior change, record it here or in the relevant child AGENTS.md

## Child DOX Index

`AGENTS.md` owns the current domain index for `.github`, `.vscode`, `src`, `desktop`, `native`, `scripts`, and `public`. Root data requirements and design live in `DATA_PLAN.md` under the root contract.

### Recording transfer and playback

- Register completed downloads in the library without starting playback. Name new YouTube files with their `yt_ID` prefix. Match imported filenames to a single library recording using the exact source ID. Other service IDs can use a device-local hostname, prefix, and query parameter or path segment.
- Store website visits separately and present them together with player history in Library Recent, with a source filter. Record actual audio or video playback from the isolated website view. Store the title, a safe link, and an available thumbnail. Playlist import from the browser uses the normal Library import and does not start playback.
- Use native text selection in the mobile editor. Keep unsaved online comments hidden until requested. Import timestamps from descriptions, comments, or the clipboard as chapters without replacing existing starts.
- Show chapter timestamps below the seek bar. Keep the three most recent points before navigation after a configurable continuous listening interval. Show them in a separate color above progress and as the first entries in the marker list. The mini-player title opens the player. Keep playback and download queues in playlist order. The playback queue supports putting recordings or a playlist immediately after the current recording or at the end without starting playback. Default narrow playlists to text rows with short titles. Keep the per-playlist override private and apply title cleanup to display only.
- A manual library-and-files backup publishes the portable library and verified copies of the media available on this device to the selected data folder. The JSON archive alone carries library records. Use the same data folder on another device to read the library and restore media copies.
