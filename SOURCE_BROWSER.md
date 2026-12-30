# Sources, downloads, and site scripts

Desktop and Android provide an audible website browser, manual offline audio/video downloads and library playlists. `bun run dev:desktop` (Debug Desktop) opens Browser inside the main native app window. `bun run dev` opens Browser in a regular tab at `http://127.0.0.1:3000/?tool=sources&tab=1` where the toolbar and menus can be annotated. Paste a YouTube video or playlist link for the official embedded player, or use the website link to open the full page in another tab. The download and import buttons use the same local host as the main app. Packaged desktop mode also uses a separate source window. Android also supports manually imported site scripts. Standalone PWA acquisition remains pending.

## Browse and download

Use **Browser** to open the website. Its toolbar has Back, Forward, Reload and Search, History, Page settings, one primary Download split button, and Close. Wide windows show the address field. On a phone, Search replaces the toolbar with address/Search/Close; closing it keeps the draft. Local files open from **Library**, not from this toolbar.

In the localhost tab, choose **Enter video or playlist link** to select the address field. The embedded YouTube player fills the space below the toolbar. Open the full website with the external-link icon beside the address field. Other pages show a link to the full website in the preview area.

Play the website with its own controls and normal sound. The toolbar no longer has a second Listen/Watch row. Opening Browser alone does not pause the application. The website has no application file, playback or window bridge. It opens pages over HTTPS: a plain `http://` link or redirect opens the same `https://` address. Only when the HTTPS address does not connect at all, the page opens over `http://` and a notice warns that the page has no encryption; do not enter important passwords there. Links that ask for a new window open in the same view. File/content access and mixed content stay blocked. Android uses a separate website profile when supported and destroys the page on backgrounding; returning reloads the last address. Website sessions stay outside library archives.

The main Download action queues the last selected audio/video format and starts the download at once. Close Browser (Close, or on Android also Back on the first page) to play that recording at once: Audio opens it in Listen, Video opens it in Watch. Playback reads the bytes that the download already saved and continues while the download runs, so the recording is transferred only one time. Leaving Browser in another way (for example the Home button, a file opened from the system, or the end of the application) does not start playback. Its chevron opens compact settings: Audio/Video, maximum video quality, optional format and estimated size, Retry size, and Download. Choices persist on this device. Size estimates use bounded metadata-only extraction, do not download media, and can be unknown. An unavailable estimate does not block downloading. Estimates are marked approximately because the finished file can differ after merging or metadata changes. Video quality is a maximum; actual quality can be lower.

On a page of any other site (not YouTube) the main action shows **Audio** and saves the audio of that page as one file. Closing Browser plays it from the same saved bytes, as for YouTube: Shravanam finds it with the site parser, the page feed or audio tag, or once with yt-dlp. Its chevron shows only Download audio. On Android, a file link of the site (for example **Скачать** on audioveda.ru) also goes to Shravanam Downloads instead of the WebView. If the page has no audio, a short notice asks you to open the page of one recording.

On Android, a site recording that you open for listening in Shravanam is saved like a YouTube recording: when automatic audio saving is on (Settings, default on), its audio goes to Downloads after the same listening time. Desktop has no automatic saving yet.

Downloads continue outside the browser and appear in **Library → Downloads**. Android queues explicit foreground work even when its deferred scheduler is refused. A blocked foreground start can wait for an accepted scheduled job. Failures name the operation instead of treating every error as low storage. The selected data-sync folder is separate from private download storage. Recorded public YouTube videos are supported; YouTube sign-in in Browser does not authenticate the extractor. Private videos and live streams remain pending. Sites whose parser has `"auth": "site-session"` are different: see **Site parsers and sign-in** below. A new APK is needed for native browser/service changes.

## Page settings: desktop version and reading mode

Some sites, for example audioveda.ru, have no phone layout and look broken on a phone. Use the **Page settings** button next to History in the Browser toolbar. Its small window shows the site name and these switches:

- **Desktop version for this site** (Android). The site gets the PC browser identity and a 1024-pixel-wide page. The page reloads and fits the screen; zoom it with two fingers.
- **Reading mode for this site** (Android and desktop). The page shows only its main text in one readable column on a black background. Audio and video of the page move to the top of this view and keep playing. Turn the switch off to return to the full page.

Each choice applies to the whole site (`www.audioveda.ru` and `audioveda.ru` are one site) and stays saved on this device until you turn it off. Reading mode finds the main text automatically; on some pages it can choose the wrong block. Then turn it off for that site.

## Playlists

Open **Library → Playlists** to create a list from saved recordings or add a YouTube playlist/channel. The main Library link field also recognizes collection links, including watch links with a list parameter. Import adds metadata without autoplay, downloading the old catalogue or enabling a new subscription. Open shows the contents; entry Play is explicit. Imported lists retain refresh and opt-in subscription controls. Android opens individual entries; desktop can advance the selected persistent playlist at EOF. M3U/PLS file import and Android background sequential playback are separate work.

## Download and use offline

The following download controls describe desktop features. Site scripts use the same Settings editor on desktop and updated Android APKs.

Use **Download** in the source toolbar, or open **Library → Downloads** and paste a YouTube video link. The library tabs stay above the intake form. Desktop and Android use the same form: a link row, then Audio or video up to 480p, 720p, or 1080p and the Download action. These are maximum resolutions, not a promise that every video provides each format. Desktop uses installed yt-dlp; video merging also needs installed ffmpeg. The app does not install either tool.

The first version runs one manual download at a time. Cancel stops it and retains partial files for retry. A download is ready only after the extractor finishes and the output media file is checked. **Play offline** opens that saved file and shares the online video's position. The last local file can restore paused after restart without fetching YouTube.

Closing Browser releases its WebViews and keeps playback and downloads active. Debug Desktop returns to the previous app screen. In modes with a separate source window, the host hides and retains the empty window until exit. Exiting the host cancels the download and saves its interrupted state. Files and the download list live in the native profile. Files that the old `Shravanam-dev` profile downloaded stay in its folder. Browser data export does not back them up yet.

## Site parsers and sign-in

Site parsers are JSON descriptions of websites other than YouTube. They contain only data: address patterns and field sources such as `jsonld:name`, `og:title`, `meta:author`, `css:h1` or `css:a.download@href`. No code from a parser runs. Shravanam has a built-in AudioVeda parser and a generic fallback for podcast RSS/Atom feeds and pages with an audio or video file. Open **Settings → Site scripts → Site parsers** to import a `.json` file, edit a parser or copy a built-in parser to the editor. A parser with the id of a built-in parser replaces the built-in one on this device, so a changed site can be fixed without a new APK. Parsers are private device settings: they are not part of library archives or exports.

Some sites play or download media only for signed-in users. For such a site the parser has `"auth": "site-session"`. Open the site in **Browser** and sign in there once; Shravanam never asks for or stores your password. After that the app reads the Browser cookies of that site's hosts only and sends them only to those hosts, to read pages, play media and check subscriptions in the background. Cookies of other sites, including YouTube, are never read. Desktop keeps a private copy in `site-sessions.json` in the native profile; Android uses the Browser cookie store of the separate website profile. Cookies never go to logs, snapshots, library archives or exports. Sign out on the website in Browser to stop this; the next copy then contains no session.

On desktop, paste the link of one recording page (for example `https://audioveda.ru/audios/1762`) or a direct `.mp3` link into the Library link field to play it, or use Download in Browser on that page. Description and timed transcript of the page are saved as materials of the recording. On Android (new APK), paste the same link into the Library link field to play it, or paste it into Library → Downloads to keep an audio copy. Android site recordings play as audio only, and Android does not yet save their page materials.

If no parser matches a site and the page has no feed, JSON-LD or audio tag with media, Shravanam asks yt-dlp once to find the media on that page. This happens only when you open, play or download the link yourself. yt-dlp gets no cookies. Subscriptions and other automatic work never use yt-dlp for other sites.

## Import or edit a userscript

Open **Settings → Site scripts** in the main window. Import a UTF-8 `.js` or `.user.js` file, or write code in the editor. Review it and use **Save and enable**. Existing scripts can be edited or switched off. On desktop, saving or switching reloads the source page and applies the current preload to its next document. On Android, return to Browser to create a new website view with the current scripts.

The first version accepts up to 32 scripts, each at most 128 KiB. It supports `@name`, `@namespace`, `@match`, URL-glob `@exclude` and `@exclude-match`, and `@run-at document-start`, `document-end`, or `document-idle`. Missing run-at means document-end. A wildcard scheme still runs only on HTTPS pages. Scripts run in the top-level website page; the app interface is outside their scope. Matching name and namespace replace an existing script. On desktop each script is a file `scripts/<name>.user.js` in the profile. `config.ini` lists the disabled files in `[Browser] DisabledScripts`. The previous text of a changed script is kept beside it as `<name>.user.js.previous`. Scripts of an older version are copied from `source-scripts.json` one time, and that file stays unchanged. Android stores these files privately outside Android backups and library archives. Its WebView must support document-start injection; otherwise disable the saved scripts or update Android System WebView. Matching is checked in the top-level HTTPS document before any script runs, including after ordinary navigation. A same-document website route change does not rerun a userscript automatically; such scripts must observe the site’s own navigation or DOM changes.

This is a userscript metadata subset, not a Violentmonkey extension. Use `@grant none`; GM APIs and external `@require`/`@resource` are not supported. There are no automatic script updates. Scripts can modify page DOM and page JavaScript, but they are not a network filtering engine and cannot guarantee blocking every redirect or server response. YouTube video-ad blocking is not part of this feature.

Example for your own site; change the match rule and selectors before saving:

```js
// ==UserScript==
// @name My page cleanup
// @namespace my-scripts
// @match https://example.com/*
// @run-at document-end
// @grant none
// ==/UserScript==

const style = document.createElement("style");
style.textContent = ".my-banner, .my-spam-popup { display: none !important; }";
document.head.append(style);
```

Use document-start when your own script must change page behavior early. Start timing and actual YouTube behavior need checks on each supported native WebView. Parser, matching, storage, isolation, and download lifecycle checks do not replace those checks.
