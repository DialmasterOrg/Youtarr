---
paths:
  - "server/modules/tvShows/**/*"
  - "server/modules/subfolderModule.js"
  - "server/routes/subfolders.js"
  - "server/modules/filesystem/showFolderCleanup.js"
  - "client/src/hooks/useSubfolders.ts"
  - "client/src/components/shared/SubfolderAutocomplete.tsx"
---

# Library folder layouts

A `__name` folder has a layout, Videos or TV shows. The downloads root is the "main folder". These rules keep Videos-only installs unchanged.

- A folder's layout (`subfolders.layout`, `videos` or `tv`) is set when the folder is created and never changes; no code path may update it.
- `libraryLayouts` caches folders in memory, changed only by `load()`, `subfolderModule.create` and `delete`. An empty cache means "no TV folders", so every guard answers as before the feature. A failed load retries every 15 s, since the database comes back without a restart.
- The layout cache exists only in the server process. Any other process (yt-dlp starts the per-video post-processor as its own) must await `libraryLayouts.load()` or read the row before asking for a layout, or every folder reads as Videos.
- Folder names that differ only in case or accents are one folder. The layout cache, folder-choice rules and TV-folder create check use `folderKey`; the registry's older listing and usage code folds case only.
- `subfolderModule.create` decides from the database row, never from the cache, so a stale cache cannot let a second layout in under an existing name.
- `folderChoice` is synchronous on purpose, so it sits beside each `validateSubFolder` call. Every folder choice is Videos-only today, channels included; `channelFolderProblem` is the one function a later phase changes to allow a channel's TV folder.
- Once a TV folder exists nothing new may be saved to the main folder: Jellyfin and Emby leave a library empty when its folder sits inside another library's folder.
- The main folder is a null or empty channel `sub_folder`, `##ROOT##`, and `##USE_GLOBAL_DEFAULT##` while the default folder is empty. A playlist's null or empty `default_sub_folder` is also the main folder, not the default.
- `mainFolder.describeMainFolderUse` fails closed: a missing downloads root counts as empty, any other listing error is rethrown. Reading an unreadable root as empty would allow a TV folder over an unmounted library.
- A TV folder is created only over an empty directory and an unused main folder; a name already registered as Videos is refused, not converted.
- `create` refuses a TV folder while `downloadsFolderBlock` reports the downloads folder unavailable: an unmounted share lists as empty, and a `__folder` on its bare mount point hides that from the wrong-mount guards. `checkLibraryAvailable` fails new installs and empty TV folders.
- A new install over an empty downloads folder defaults to `Videos`; `config.example.json` keeps `""` because `mergeWithTemplate` copies missing keys into existing configs.
- Route files get tvShows modules by injection or by requiring the submodule file, never an aggregator, because wiring tests mock modules by hand. `server.js` requires the aggregator, which those tests mock through `mockTvShowsModules()` in `testUtils.js`.
- `SubfolderAutocomplete` shows an unavailable option disabled with its reason, never hides it. The reason stays out of the closed picker through `Select`'s `renderValue`, because Radix copies the selected item's content into the trigger.
