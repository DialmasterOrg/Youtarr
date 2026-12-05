---
paths:
  - "server/modules/reorganize/**/*"
  - "server/routes/tvReorganize.js"
  - "server/models/reorganizerun.js"
  - "server/models/watchstatushold.js"
  - "server/modules/mediaServers/watchStatusHolds.js"
  - "server/modules/mediaServers/watchStatusPushBack.js"
  - "server/modules/mediaServers/watchStateCompare.js"
  - "server/modules/sidecarWriter.js"
  - "server/modules/videoInfoStore.js"
  - "client/src/components/shared/Reorganize/**/*"
  - "client/src/components/layout/ReorganizeBanner.tsx"
  - "client/src/types/reorganize.ts"
---

# Moving downloads

Moving downloaded files when a channel switches between Videos and TV show or to another TV shows folder, and the main folder move into a Videos folder; the lock, the run record, and the watch state restored afterwards. Users read "move" and "watch state"; "reorganize", "run" and "hold" are code names only.

## Runs

- The saved settings are the plan: a run moves files to where the channel's saved `sub_folder` (or a main folder run's stored target) puts them. Nothing is stored per item or rolled back, so Retry and recovery reconcile alike.
- Each run is a `reorganize_runs` row. Retry adds one for the same scope (refused for a completed run or one the lock names); recovery resumes a row once nothing blocks it, else closes it partial after 30 minutes.
- At startup the rescan starts only once `recover()` has settled: on a half-moved library it would repoint a video's row at the media file already at its destination, and the resumed run would then skip that video's other files.
- A `running` row holds the lock from startup (`guardInterrupted`, before listen) until recovery resumes or closes it: a file check, delete or save in between would act on half-moved files.
- With the database unhealthy at listen no recovery follows, so `releaseGuard` lets that lock go; the rows stay `running` until the next restart resumes them.
- Downloads queued meanwhile never delay the resume, unlike a start: jobs from before the restart are terminated at startup, so a queued one was added after the switch was saved.
- Recovery keeps that lock from one interrupted run to the next (`keepLock`): released in between, the file check could mark a later run's half-moved video missing.
- A Retry stores `detail.movedBefore` (what earlier runs of the move moved): its own counts start at 0, and the nothing-moved text, whose advice would move those videos back, shows only when that is 0 too.
- A channel's settings are saved before `start` answers, so a client may treat a started move as saved. A refused save rejects `start`, ends the row failed, frees the lock and moves nothing.
- That row is marked `saveRefused` and skipped when a channel's latest unmoved run is looked up: it switched nothing, and must not hide an earlier run's unmoved videos.
- A stored run error is always user-ready text (a refusal below 500, or a fixed sentence pointing at the log), never an error's own message: those carry container paths.
- On every end `total` equals `moved` plus `failed`. A run that stops before its plan counted anything records what is left (at least 1), so it reads as unmoved and Retry stays reachable.
- A main folder run with failures ends failed when nothing moved and partial otherwise, even when it created the TV shows folder; callers branch on `detail.tvFolderCreated`, not the status or failure count, to know whether it exists.
- Progress is broadcast as `reorganizeProgress` (at most once a second, every 5 s, at the end, and again once the scans are stored) and never replayed on connect, so a client reads the run itself.
- `finishServers` requests the scans, hands them over (stored, final message again) and schedules the restores before refreshing playlists: a playlist sync polls servers for moved files they list only once asked to scan.

## Moving files

- `relocateDirectory` moves a whole folder, names kept, and rebases its rows by prefix (the main folder move, a show folder between TV shows folders); `moveVideo` moves and renames one video (a channel crossing Videos and TV).
- `moveVideo` moves a video's files all or none: on any failure the files already at their destination go back, so a video is never split across two places.
- A failed `moveVideo` sets `filesMoved` only on a definite answer: true keeps the video's watch state hold and lets Retry finish it, false means verified back home, unset means its files were never reached.
- A planned destination already holding the video's own media file (a stop between a rename and its row update) becomes a resumed item, so the mover finishes sidecars, row and info.json instead of reporting the video missing.
- An episode's number is stored before any of its files move, so only a numbered video can be half moved and a retry plans the same destination.
- A file anywhere under the channel's folder in the target Videos folder is in place and never renamed, whatever its name, so a move back to Videos touches only what sits elsewhere.
- An episode is in place only when it holds a stored number in the show and sits in a season folder under its stored file stem; otherwise it is an item, so its number gets stored.
- A video has one owner, the channel its classification names, else the row's `channel_id`: a VEVO or Topic upload kept by its owner's show is never claimed by two TV channels.
- A merge into an existing folder never replaces a file: files are grouped by the `[id]` in their names and a group moves all or none; a group meeting another file stays at the source as a collision.
- Across filesystems a folder is copied to `.reorganize.part` and renamed into place; the source then loses only files whose size and mtime still match the pre-copy snapshot, so a file written during the copy survives.
- When a move across filesystems cannot remove its source, it deletes its own copy again (a folder: the copies of what the source still holds), so a refused source never leaves a file in two places.
- With nothing left, a channel run also finishes the whole move's folders (show NFO and art, emptied folders, the channel .m3u) from the saved channel and `detail.from`: earlier runs or the part before a restart moved the rest.
- Both ends of every move are checked to lie inside the downloads folder, and walks of its root skip `__` folders, dot entries and `.arr-staging`.

## Main folder move

- It moves only top-level entries some videos row (removed or not) points into, plus videos saved directly in the root. Entries no row names are listed as staying and never touched: Youtarr cannot tell what they are.
- A row whose stored folder is gone from disk neither keeps the main folder in use nor is moved or cleared: `describeMainFolderUse` counts an entry only when it exists on disk and a row points into it.
- NAS index folders (`@eaDir`, `.@__thumb`) and ignorable entries left at both ends of a merge never fail a folder, unless an entry carries a video id and that video really stayed: otherwise every Synology move would end partial.
- After a merge that leaves the source folder on disk, rows under it whose files are all gone from it are rebased to the destination, or those deleted and missing rows would keep the main folder in use.
- Channels, playlists and the default folder naming the main folder switch to the target before folders move; a failed config write puts the rows and the in-memory default back, so a retry does not read the switch as done.
- The TV shows folder is created only once nothing uses the main folder. `subfolderModule.create` skips its lock check only for this create (`reorganizing: true`), because the run holds the lock then.
- The library edits use `detail.servers`, recorded before files first move and carried to a Retry: a check made afterwards can read a stale item, sampled before a server rescans, as a folder mounted at the downloads folder.
- Each library edit lists every Videos folder, the target first: narrowing a library on the whole downloads folder to the target alone would drop the other Videos folders from it.
- `detail.destinations` and `looseVideos` cover only the run's own part, read from the rows' paths afterwards; the result uses them only when they add up to `moved` and `videos`, which a resumed run's earlier part breaks.

## The lock

- `reorganizeLock` is in memory and dependency-free, so the job queue, the task manager and the routes read it synchronously without an import cycle, and an install that never moves anything pays no I/O for it.
- A start is refused while any download job is In Progress or Pending: a queued job may carry the MP3 download type chosen before the switch and would save an `.mp3` episode.
- It is also refused while the rescan, library repair, auto-removal, watch status sync, yt-dlp update or a playlist sync runs, and when a failing downloads folder check covers present rows; a check that throws or times out blocks.
- A channel run covers all of the channel's videos by id as it takes the lock, before the plan (minutes on a large channel), because deletes ask the lock by video id only.
- The delete refusal sits in `videoDeletionModule.deleteVideoById`, before the row read, because every delete path (the page, the External API, each auto-removal strategy) reaches it; a covered video's files may be half way to their new place.
- The file check returns its rows unchanged while the lock is held: a file between its old and new place would read as missing.
- Under an everything lock (a main folder move), `/updateconfig` refuses a changed default folder and playlist subscribe, delete, disable and folder saves are refused: a stale settings view would undo the move's own switch.
- The array form of `/updatechannels` and the delta form share one refusal in `channelCatalog`: under an everything lock any change is refused, otherwise each channel it would disable is checked before anything is written.

## Watch state holds

- Before files move, each watched or in-progress `video_watch_status` row of a moving video is snapshotted into `watch_status_holds`; for Plex only the owner, since other accounts come from play history, which a move never resets.
- Holds are taken only for videos that will move: re-holding gives a pending hold the new `run_id`, and releasing an in-place video would end the restore an earlier run still waits for.
- Holds of videos a run did not move are ended in `finally`, since their files stay where the servers know them; a video whose files reached the destination keeps its hold even when its move then failed.
- Before files move, `recordServerPaths` stores each server's own path for a held video (one untied item matching file and folder); afterwards any other item matching the new path counts as the moved file, whatever the server calls the folder.
- A resumed run records server paths only for the holds it just made: re-recording a moved video would point its hold at the new item, and its watch state would never be restored.
- Without a recorded path, the item must match the current path with more trailing segments than the old path, because between TV shows folders the stale item shares the show, season and file names.
- `watchStatusSync` passes each server's matches through `applyHolds`, which drops downgrades of held rows: until a rescan the server lists the stale item, and the moved one looks new and unwatched.
- A hold is restored when the item at the current path shows at least the held state, or a newer watch. Restored holds are kept, because the echo check below still needs them.
- A push stamps the item with the push time, so a last-watched time within 10 minutes of `last_pushed_at` is that echo, not a watch: the row keeps its play count and last-watched time.
- Push-back reads the item's state first and writes nothing over a state at least as watched or watched since the snapshot; a failed read never writes, since a blind write could undo a later watch.
- A hold is pushed once, and again only when a sync finds the item at the new path below the held state: a blind re-push could undo a watch made in between.
- Push-back runs 1, 5 and 15 minutes after a move and after every sync (failed attempts an hour apart), one pass at a time, and stops asking a server found down for the rest of that pass.
- Re-holding a row for a later move resets its push record and server path, which belong to the earlier location; a pending hold keeps the stronger snapshot of the two.
- A pending hold not restored within 14 days ends (`ended`) and stops protecting its row, with one log warning; one last seen unchanged at its old path ends without the warning, since the server kept that state.
- `unchanged_seen_at` is cleared on every pending hold of a server not seen unchanged in its latest sync, so a stale item seen once and then dropped still expires with the warning.
- `restoreProgress` leaves ended holds out; with no run id it counts only runs that still have a pending hold, because restored holds are kept forever and totals would grow with every move.
- `restoreProgress` counts videos, not holds: a video is restored on a server once all its holds there are, and a pending hold pushed without an error counts as restored, since only a sync marks it so.
- Hold work in the sync (`applyHolds`, expiry, push-back) is skipped through the cached `hasHolds()` flag, loaded at startup before any sync, so an install that never moved reads nothing from `watch_status_holds`.

## Client

- The banner only listens to `reorganizeProgress`, so a page opened after a partial move ended shows none; it requests nothing until View, except one `/getconfig` read per final message of a main folder move.
- That read hands every open `useConfig` copy the new default folder and `hasTvFolders` (`CONFIG_PATCHED_EVENT`): the Settings page posts the whole config, and its old default would undo the move's switch.
- A run's final message comes twice (again once the scans are stored): the dialog reports `onFinished` once per run id, and the banner keeps a closed run closed.
- A library edit that turns done on Check again makes the client itself ask that server to scan, through the library check steps' hook (`useScanAfterCheck`) and route; reading the run never scans.
- Media server menu names in a move's steps come only from `shared/LibraryCheck/serverMenus.ts` and `libraryTypes.ts`, never from memory; the media server docs quote them, so the app and the docs give the same steps.
