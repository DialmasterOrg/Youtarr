---
paths:
  - "server/modules/tvShows/**/*"
  - "server/modules/subfolderModule.js"
  - "server/routes/subfolders.js"
  - "server/modules/filesystem/showFolderCleanup.js"
  - "client/src/hooks/useSubfolders.ts"
  - "client/src/components/shared/SubfolderAutocomplete.tsx"
  - "server/routes/tvShows.js"
  - "server/modules/download/downloadSettingsResolver.js"
  - "client/src/utils/tvFolders.ts"
  - "client/src/types/tvShows.ts"
  - "client/src/components/ChannelPage/components/ChannelTvSection.tsx"
  - "client/src/components/ChannelPage/components/TvFolderSetup.tsx"
  - "client/src/components/ChannelPage/components/TvLibraryNote.tsx"
  - "client/src/components/ChannelPage/hooks/useChannelTv.ts"
  - "client/src/components/shared/EpisodeChip.tsx"
  - "client/src/components/Subscriptions/components/chips/TvChip.tsx"
---

# Library folder layouts

A `__name` folder has a layout, Videos or TV shows. The downloads root is the "main folder". These rules keep Videos-only installs unchanged.

- A folder's layout (`subfolders.layout`, `videos` or `tv`) is set when the folder is created and never changes; no code path may update it.
- `libraryLayouts` caches folders in memory, changed only by `load()`, `subfolderModule.create` and `delete`. An empty cache means "no TV folders", so every guard answers as before the feature. A failed load retries every 15 s, since the database comes back without a restart.
- The layout cache exists only in the server process. Any other process (yt-dlp starts the per-video post-processor as its own) must await `libraryLayouts.load()` or read the row before asking for a layout, or every folder reads as Videos.
- Folder names that differ only in case or accents are one folder. The layout cache, folder-choice rules and TV-folder create check use `folderKey`; the registry's older listing and usage code folds case only.
- `subfolderModule.create` decides from the database row, never from the cache, so a stale cache cannot let a second layout in under an existing name.
- `folderChoice` is synchronous on purpose, so it sits beside each `validateSubFolder` call. Only a channel's own folder may be a TV folder (`channelFolderProblem`); every other choice (playlist, default, dialog) is Videos-only.
- A channel is a TV channel when its own `sub_folder` names a TV folder, subscribed or not. A sentinel never counts, because the default folder is always Videos.
- `routing.resolveDestination` is the only caller of `resolveFinalSubfolder`. A non-channel choice that resolves to a TV folder, or anything resolving to the main folder while TV folders exist, goes to the default folder.
- That redirect goes to the main folder instead when the default folder is empty or a TV folder (a hand-edited config): a Videos answer never lands in a TV folder.
- A show's folder name is pinned in `tv_shows.folder_name` at creation and never follows an uploader rename, so a rename cannot start a second show folder.
- Episode numbers are never upserted: MySQL's ON DUPLICATE KEY UPDATE also fires on the episode key and would overwrite the video holding that number.
- TV is video-only: a saved MP3 type is refused, and a download-time MP3 type is downgraded for a video that will be an episode.
- Episode files are replaced through a `.part` staging file and a rename: fs-extra's overwrite removes the destination before a cross-device copy.
- MP4 tags never carry the season or episode atoms: AtomicParsley keeps 16 bits and ffprobe reads 8.
- A TV folder's own directory is never removed by the orphan sweep or the post-delete cleanup: a media server library points at it.
- Show folder cleanup keeps a show folder that present videos are on record in, like channel folders: the wrong-mount checks read the first folder under a library folder as the channel folder.
- Until the mover exists, a channel with downloads cannot cross layouts or change TV folders. Phase 4 replaces this guard.
- Asking the layout route for the layout a channel already has, with no folder, saves nothing: a resolved other folder (the remembered Videos folder, the default) would move the channel's files.
- Once a TV folder exists nothing new may be saved to the main folder: Jellyfin and Emby leave a library empty when its folder sits inside another library's folder.
- The main folder is a null or empty channel `sub_folder`, `##ROOT##`, and `##USE_GLOBAL_DEFAULT##` while the default folder is empty. A playlist's null or empty `default_sub_folder` is also the main folder, not the default.
- `mainFolder.describeMainFolderUse` fails closed: a missing downloads root counts as empty, any other listing error is rethrown. Reading an unreadable root as empty would allow a TV folder over an unmounted library.
- A TV folder is created only over an empty directory and an unused main folder; a name already registered as Videos is refused, not converted.
- `create` refuses a TV folder while `downloadsFolderBlock` reports the downloads folder unavailable: an unmounted share lists as empty, and a `__folder` on its bare mount point would hide that from the wrong-mount guards.
- `create` uses `downloadsFolderBlock`, not `checkLibraryAvailable`, which fails new installs and every empty `__folder`: it would block the first TV folder on every install.
- A new install over an empty downloads folder defaults to `Videos`; `config.example.json` keeps `""` because `mergeWithTemplate` copies missing keys into existing configs.
- Route files get tvShows modules by injection or the submodule file, never the aggregator: wiring tests mock modules by hand. `server.js` requires the aggregator, mocked through `mockTvShowsModules()` in `testUtils.js`.
- `SubfolderAutocomplete` shows an unavailable option disabled with its reason, never hides it. The reason stays out of the closed picker through `Select`'s `renderValue`, because Radix copies the selected item's content into the trigger.
