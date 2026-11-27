# Sinterklaas Dobbelspel

A Dutch, offline-first Sinterklaas dice game for one family around one table. Default setup is six players, three presents each, a twenty-minute finale and one golden pepernoot per player.

## Develop locally

Use Node.js 24 LTS and npm. Install dependencies from the lockfile.

```sh
npm ci
npm run dev
```

Vite's development server has hot reload and does not register a service worker. To exercise the production service worker locally:

```sh
npm run build
npm run preview
```

Use the localhost preview URL printed by Vite. For a custom host or a phone on the same network, serve through HTTPS for service workers and Screen Wake Lock; a plain HTTP LAN address will not offer these APIs.

## How the game works

- Enter players in seating order, clockwise from the first player. Pass presents to the physical neighbour indicated by the instruction.
- Use the on-screen die or tap the result of a physical die. A successfully completed extra-roll action keeps the same player. Skipping or blocking that action ends the turn. An extra roll still pending when the group confirms a completed round is dropped; the same player starts the next round.
- At the table, enforce gift limits, minimum holdings in the third round, and protections. Before round three, bring every player within those boundaries. A collective pass must be feasible at once; otherwise players should skip it. The next action must not immediately reverse an exchange or theft involving the same gift.
- Pick the recipient or exchange participants in the app before offering an exchange or theft joker. A confirmed block finishes the current turn. A reroll replaces the pending die result and keeps the current turn, including its extra-roll status. For permanent protection, confirm that an owned gift was marked. Use visibly different markers for permanent and temporary protection; a temporary marker expires at the beginning of that player's next regular turn.
- Undo the last ordinary resolution before the next roll. Reverse any physical changes before confirming. Undo does not rewind the clock, round transitions or spendable jokers. A joker use clears existing undo history.
- At the finale, leave permanently protected gifts with the owners and rebalance the remaining gifts to the configured allocation. The final timer may expire during a physical action: use the actual gifts on the table for redistribution.

## Architecture

- React, strict TypeScript and Vite. The pure game transitions in `src/game.ts` take explicit timestamps, validate target positions, and never model individual gifts or inventories. Digital dice use rejection sampling over random bytes.
- `src/storage.ts` validates the versioned localStorage envelope and nested state. Mutations persist synchronously before rendering. Invalid envelopes fall back to defaults, while invalid game records preserve valid settings. Tentative recipient picks can be selected again after restoring. Use one game tab or installed instance per device; simultaneous tabs are not synchronised.
- The finale clock stores an absolute wall-clock deadline or the paused duration. Mutations, page restoration, foreground events and scheduled checks reconcile elapsed time. An OS-suspended tab settles on return; while paused, elapsed wall time does not consume game time.
- `src/wakeLock.ts` keeps one request in flight, releases when hidden or inactive, and retries within a bounded budget in the foreground. A paused game stays eligible. The indicator only reports an active lock after acquisition.
- `src/media.ts` uses generated Web Audio tones and browser speech synthesis. It cancels previous speech before speaking and prefers an installed Dutch voice. Automatic speech defaults off. When explicitly enabled or requested, a browser-supplied remote Dutch voice may be used online if there is no local Dutch voice. Core gameplay and generated sounds work without a connection.
- The Vite PWA plugin builds a precached shell with local artwork, styles, icons and JavaScript. New workers wait by default; the update control is available only when there is no unfinished game. The application needs no backend, account, external asset requests or analytics.
- Original vector artwork lives in `artwork/`. The app ships optimised WebP and PNG derivatives in `public/`. Asset generation is not part of the app build.

The npm override pins the build-only Workbox glob dependency to an audited release. Remove it once Workbox declares a patched range.

## Validate

```sh
npm run lint
npm run typecheck
npm test
npx playwright install --with-deps chromium webkit
npm run test:e2e
npm run build
```

Vitest covers the 18 instruction paths, turn order, bonus rolls, targets, joker and undo rules, timer transitions, persistence, and the media and wake-lock services. Playwright runs the full flow in Chromium and browser compatibility checks in Chromium and WebKit. It serves the production build under a Pages-style subpath. Tests include axe checks, phone and tablet viewports, offline reload, recovery, and simulated wake-lock events and unsupported APIs. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` only if running against an existing local Chromium executable.

## Deploy to GitHub Pages

1. Open the repository's **Settings → Pages → Build and deployment** and select **GitHub Actions** as the source.
2. Merge to the default branch to run validation and publish. You can also run **Verify and deploy** manually from that branch. The job publishes `dist/` and reports the deployed URL through the `github-pages` environment.
3. Check the published URL over HTTPS. For this project, the standard address is `https://aritmeester.github.io/sinterklaas-dobbelspel/`.

The workflow reads the Pages base path and uses it for the manifest, assets, service-worker scope and offline navigation. For manual deployment, use `APP_BASE=/repository-name/ npm run build` for a project site or `npm run build` at the domain root. GitHub plan eligibility applies to private repositories, and the published site's visibility depends on your GitHub Pages account and settings.

## Install and verify on devices

- Android Chrome: open the site online, then use **Install app** or **Add to Home screen** from the browser menu.
- iOS/iPadOS Safari: open the site online, then use **Share → Add to Home Screen**.
- Give the first load time to cache the app. The in-app installation dialog reports offline readiness. Storage clearing, private browsing and OS cache eviction can remove locally saved games or the offline cache.
- Check actual home-screen installation, OS wake-lock behaviour under battery restrictions, and Dutch voice availability on the intended devices. Browsers or operating systems may deny screen wake lock or restrict audio until a user gesture. The screen stays accurate and instructions remain visible when an optional browser feature is unavailable.
