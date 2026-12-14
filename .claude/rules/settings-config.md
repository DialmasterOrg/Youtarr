---
paths:
  - "server/modules/configModule.js"
  - "server/modules/constants/nasFolders.js"
  - "server/routes/config.js"
  - "client/src/config/**/*"
  - "client/src/hooks/useConfig.ts"
  - "client/src/components/Configuration/**/*"
  - "client/src/components/Settings/Settings.tsx"
  - "client/src/components/Settings/SettingsIndex.tsx"
  - "client/src/components/Settings/AboutSection.tsx"
  - "server/modules/supportPromptModule.js"
  - "server/routes/supportPrompt.js"
  - "client/src/components/layout/SupportPromptDialog.tsx"
  - "client/src/components/shared/SupportLinkButtons.tsx"
---

# Settings and config

`config/config.json`, the `/getconfig` and `/updateconfig` routes, and the Settings pages.

- New config fields go in the `CONFIG_FIELDS` registry (`client/src/config/configSchema.ts`), which derives types, defaults and change tracking, in `docs/CONFIG.md`, and in `config/config.example.json` with the same default (`configSchemaAlignment.test.ts` compares them).
- Legacy `cronSchedule` is auto-migrated to `channelDownloadFrequency` at startup.
- The client saves the full config, so one invalid stored value would block every Settings save: `configModule` corrects or clears hand-edited values on load (startup and the file-watch reload) instead of rejecting them (`normalizeStorageSizeFields`, `scheduleConfig.normalizeToMinimumInterval`).
- The new-install `Videos` default (`downloadsFolderIsEmpty`) ignores `lost+found`, `#recycle` and `NAS_INDEX_FOLDERS`: a Synology share or bare ext4 disk would otherwise start on the main folder and need the main folder move for its first TV shows folder.
- `/updateconfig` re-checks custom yt-dlp options and the notification link template only when their value changed, so an unchanged bad value cannot block every save; schedules and storage sizes are validated on every save.
- The folder rules in `/updateconfig` judge `defaultSubfolder` and each Sonarr/Radarr category's subfolder (matched by category name) only when changed: a stored one can turn invalid later, and the client saves the whole config.
- `/updateconfig` judges `newChannelTvFolder` only when changed and stores the folder's registered spelling: a stored value whose folder was deleted counts as Videos and must not block every Settings save.
- During a main folder move, `/updateconfig` refuses a changed `defaultSubfolder` with 409, because the move sets the default folder itself. The invariant is in `.claude/rules/reorganize.md` under "The lock".
- `/updateconfig` always returns `customArgsCheck` for the value it saved; the client applies it after Save.
- `/getconfig` carries `customArgsCheck` for the saved value, and the client renders the blocked, unreadable and warning notices from the server (`sections/components/CustomArgsCheckAlerts`); the yt-dlp option list never reaches the client.
- `hooks/useConfig.ts` is a legacy raw-`fetch` hook; do not copy it (new hooks use axios). `useConfig().loggingStatus` exposes `/getconfig`'s `logging` block.
- `CONFIG_UPDATED_EVENT` is a full config refresh; `CONFIG_PATCHED_EVENT` copies server-saved keys into both the draft and the saved copy, leaving other draft edits alone (a `libraryFolders` block sets `hasTvFolders`). They are the only sanctioned custom events for decoupled config refresh.
- Settings sections live under `Configuration/sections/` (routed as `/settings/<key>` from `Settings/SettingsIndex.tsx`), reusable settings UI in `Configuration/common/`, feature hooks in `Configuration/hooks/`.
- The Jellyfin and Emby routes in `Settings.tsx` render the same `MediaServerPlaylistSection`, each with its own `key`: unkeyed, React keeps one instance across both pages and one server's revealed API key, test result and user list show on the other.
- `SETTINGS_PAGES` keeps each group's pages adjacent, in `SETTINGS_GROUPS` order: the sidebar and top-nav menus print a group heading wherever the group changes, and the Settings index lists the same groups.
- Phones get no sub-item strip on Settings pages (`hideSubItemsOnMobile` in `AppShell.tsx`): 21 chips were unusable, so the bottom bar's Settings tab opens the index, which is the menu.
- `supportPromptShownAt` is server-owned: `supportPromptModule` stamps it when the one-time donation prompt is displayed (not on dismissal), and `/updateconfig` keeps the stored value, because a save from a stale tab would otherwise bring the prompt back.
- The donation prompt is never shown on Elfhosted, whose users already pay through their host; the About page links show everywhere. `?supportPrompt=preview` displays it without asking the server or recording anything.
- Storage limits (`/settings/storage-limits`, `StorageLimitsSection.tsx`) read the pause status through `hooks/useDownloadPauseStatus`; the pause rules are in `.claude/rules/downloads.md`.
- `routes/config.js` also serves the cookie upload, status, delete and test endpoints; the `POST /api/cookies/test` rules are in `.claude/rules/cookies.md`.
- `/getconfig` carries a read-only `libraryFolders.hasTvFolders`; `useConfig` strips it before the config is kept and exposes it as `hasTvFolders`.
