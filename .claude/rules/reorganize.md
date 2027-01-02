---
paths:
  - "server/modules/reorganize/**/*"
  - "server/modules/constants/nasFolders.js"
  - "server/modules/videoOwner.js"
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
  - "client/src/components/LibraryFolders/hooks/useReorganizeSummary.ts"
  - "client/src/components/LibraryFolders/hooks/useMoveDialog.ts"
  - "client/src/types/reorganize.ts"
---

# Moving downloads

Moving downloaded files when a channel switches between Videos and TV show or to another TV shows folder, when a change to its title shows moves downloads, and the main folder move into a Videos folder; the lock, the run record, and the watch state restored afterwards. Title shows themselves are in `.claude/rules/title-shows.md`. Users read "move" and "watch state"; "reorganize", "run" and "hold" are code names only.

## Runs

- The saved settings are the plan: a run moves files where the channel's `sub_folder` and title show rows (or a main folder run's target) put them. Nothing per item is stored or undone, so Retry and recovery reconcile alike.
- Each run is a `reorganize_runs` row. Retry adds one of the same kind and scope (not for a completed or locked run); recovery resumes a row once nothing blocks it, else closes it partial after 30 minutes.
- A channel's `channel` and `titleShows` runs share its scope, and the latest run of either kind decides the channel's unmoved videos: each run reconciles the whole channel.
- At startup the rescan starts only once `recover()` has settled: on a half-moved library it would repoint a video's row at the media file already at its destination, and the resumed run would then skip that video's other files.
- A `running` row holds the lock from startup (`guardInterrupted`, before listen) until recovery resumes or closes it: a file check, delete or save in between would act on half-moved files.
- With the database unhealthy at listen no recovery follows, so `releaseGuard` lets that lock go; the rows stay `running` until the next restart resumes them.
- Downloads queued meanwhile never delay the resume, unlike a start: jobs from before the restart are terminated at startup, so a queued one was added after the switch was saved.
- A main folder run stopped after a folder's rename but before its rows' rewrite fails the presence probe by itself; closing it would end the holds of videos that did move. So it repairs its rows first; the full gate still decides.
- Before the gate, recovery and a main folder Retry repair (`_repairMainFolderRows`) only after its check answers not-found, at most once per run, also during the 30 minute wait: repeated, it would stat a hung mount in a loop.
- Every main folder run repairs the rows an earlier attempt left before it reads the videos it holds: a repaired row re-held would record the server's new item as the old one, never pushed.
- Repaired rows count as moved by the run (`repairedBefore`, `repairedPart`): the follow-up scans, schedules restores and refreshes playlists for those videos in the folders they really sit in (a joined Videos folder too), since the run never holds them.
- A main folder Retry checks competing work under the lock before its early repair changes rows. Refused after a repair, the prior run keeps what was repaired (`detail.repairedBefore`, ids capped, folders always) for the next Retry; an accepted Retry clears it.
- `forgetStoredFilesProbe` runs after every repair that ran, a throwing one included (it may have rewritten rows): the gate would otherwise answer from its cached not-found.
- Recovery keeps that lock from one interrupted run to the next (`keepLock`): released in between, the file check could mark a later run's half-moved video missing.
- A Retry stores `detail.movedBefore` (what earlier runs of the move moved): its own counts start at 0, and the nothing-moved text, whose advice would move those videos back, shows only when that is 0 too.
- A channel's folder, or its title shows and numbers, are saved before `start` answers, so a client may treat a started move as saved. A refused save rejects `start`, ends the row failed, frees the lock and moves nothing.
- That row, of either kind, is marked `saveRefused` and skipped when a channel's latest unmoved run is looked up: it saved nothing, and must not hide an earlier run's unmoved videos.
- A stored run error is always user-ready text (a refusal below 500, or a fixed sentence pointing at the log), never an error's own message: those carry container paths.
- A video the plan cannot move counts as failed, else the run ends completed and refuses Retry; only `missing` (no media file left) does not. `incomplete`: one is left. `unreadable`: a listing error other than ENOENT or ENOTDIR.
- On every end `total` equals `moved` plus `failed`. A run that stops before its plan counted anything records what is left (at least 1), so it reads as unmoved and Retry stays reachable.
- A main folder run with failures ends failed when nothing moved and partial otherwise, even when it created the TV shows folder; callers branch on `detail.tvFolderCreated`, not the status or failure count, to know whether it exists.
- A main folder run without a TV shows folder stores `detail.tvFolder` null and completes with `tvFolderCreated` false, so callers ask whether one was asked for (`detail.tvFolder !== null`) before reading `tvFolderCreated`.
- Progress is broadcast as `reorganizeProgress` (at most once a second, every 5 s, at the end, and again once the scans are stored) and never replayed on connect, so a client reads the run itself.
- `finishServers` requests the scans, hands them over (stored, final message again) and schedules the restores before refreshing playlists: a playlist sync polls servers for moved files they list only once asked to scan.

## Moving files

- `relocateDirectory` moves a whole folder, names kept, and rebases its rows by prefix (the main folder move, a channel show folder between TV shows folders); `moveVideo` moves and renames one video (a layout switch, a new show or number).
- A retry moves a remembered show folder (`showFrom`) whole only while no other channel's show row, retired or not, sits there; else its videos move one by one.
- Such a Retry keeps that folder out of both cleanups (`finishFiles`, each `moveVideo`; `keepFolders`), because another channel may own it; a later new run of the channel has no old location, so no such guard.
- Between TV shows folders title show episodes move video by video to where `followChannel` puts their show, names unchanged: only the channel's own show folder moves whole.
- `moveVideo` moves a video's files together, and on a refused file puts the moved ones back; a failed move back or a stop can leave a video in both places, which the result lists and Retry finishes.
- A failed `moveVideo` sets `filesMoved` only on a definite answer: true keeps the video's watch state hold and lets Retry finish it, false means verified back home, unset means its files were never reached.
- A planned destination already holding the video's own media file (a stop between a rename and its row update) becomes a resumed item, so the mover finishes sidecars, row and info.json instead of reporting the video missing.
- An episode's number is stored before any of its files move, so only a numbered video can be half moved and a retry plans the same destination.
- For a date-numbered item the mover hands the review's number to the allocator as `planned`: the run moves in id order, the review numbers by upload second, and videos sharing a minute would otherwise swap numbers.
- A file anywhere under the channel's folder in the target Videos folder is in place and never renamed, whatever its name, so a move back to Videos touches only what sits elsewhere.
- An episode is in place only when it holds a stored number in its planned show and sits in that show's season folder under its stored file stem; otherwise it is an item, so its number gets stored.
- A video has one owner (`videoOwner`): the channel its classification names, else `videos.owner_channel_id`, else the row's `channel_id`. Moves, the has-downloads check, title planner and video dialog share it, so a VEVO or Topic upload is never claimed twice.
- `adoptableRows`: an older download (no stored owner or classification, untracked uploader) has no link, so the channel listing it, else the one whose unique folder name holds it, takes it; another `channels` lister blocks it. TV installs only.
- A merge into an existing folder never replaces a file: files are grouped by the `[id]` in their names and a group moves all or none; a group meeting another file stays at the source as a collision.
- Across filesystems a folder is copied to `.reorganize.part` and renamed into place; the source then loses only files whose size and mtime still match the pre-copy snapshot, so a file written during the copy survives.
- `moveFileNoClobber` takes a file at the destination as the finished copy, and removes the source, only with the same size and the same bytes, on every filesystem: size and mtime prove nothing, since Youtarr stamps the upload date as mtime.
- After the comparison it stats both paths again and refuses (EEXIST) when either changed: the read can take minutes, so a path may name another file by then, and the removed source must be the compared one.
- In a group move, a source whose identical copy is at the destination is removed only once every file of the video moved (`deferIdenticalRemoval`, 'identical'): a rejected group then leaves both sides as they were.
- When a move across filesystems cannot remove its source, it deletes its own copy again (a folder: the copies of what the source still holds), so a refused source never leaves a file in two places.
- With nothing left, a channel run also finishes the whole move's folders (channel show NFO and art, emptied folders, the channel .m3u) from the saved channel and `detail.from`: earlier runs or the part before a restart moved the rest.
- Both ends of every move are checked to lie inside the downloads folder, and walks of its root skip `__` folders, dot entries and `.arr-staging`.
- The write test before a move refuses a folder outside the downloads folder as unwritable, before creating anything: a hand-edited default folder name could otherwise make it create and write a probe file anywhere.

## Title show moves

- A `titleShows` run is a channel run whose save step writes show definitions and numbers (`saveForMove`) instead of the folder; Retry and recovery save nothing and reconcile from the stored rows.
- Title rows reach `planChannel` only through `titleRun.titlesOf` (the title planner), never straight from the table: a `pending_number` row carries its title episode only in the plan.
- A run, Retry or recovery classifies only the channel's downloaded `pending_number` videos and takes every other row as stored, so a retitle never renumbers mid-move; the reviews classify fully.
- Whether a plan has title shows is one `listTitleShows` read per plan to a TV shows folder, never the cached `hasActiveShows`, which another process or an unloaded cache answers false.
- Only an `assigned` or `pending_number` row in an active title show sends a video there; every other downloaded video is an episode of the channel's own show, else a save would answer `REORGANIZE_REQUIRED` forever.
- A waiting title episode's number is stored before its files move, only while still pending. When another video took it, the video is recorded as a downloaded duplicate and numbered into the channel's own show first.
- A channel saved into a TV shows folder is classified again after the folder save, before its plan, so videos downloaded while it rested join their shows; a failure is logged and the run moves from stored rows.
- A `titleShows` run rewrites every active title show's NFO files when it finishes, also when no video moved and some failed: the names are saved already, and a name change moves no file.
- The move preview route takes a `createClassificationLimiter` (60 a minute), like the show preview: planning a channel with title shows can start a Python classification.
- `titlePending` also runs inside the per-video post-processor (through `titleEpisodeAssigner`), so it must stay free of server-only state: no runner, lock or timers.

## Main folder move

- It moves only top-level entries some videos row (removed or not) points into, plus videos saved directly in the root. Entries no row names are listed as staying and never touched: Youtarr cannot tell what they are.
- A row whose stored folder is gone from disk neither keeps the main folder in use nor is moved or cleared: `describeMainFolderUse` counts an entry only when it exists on disk and a row points into it.
- NAS index folders (`@eaDir`, `.@__thumb`) and ignorable entries left at both ends of a merge never fail a folder, unless an entry carries a video id and that video really stayed: otherwise every Synology move would end partial.
- After a merge that leaves the source folder on disk, rows under it whose files are all gone from it are rebased to the destination, or those deleted and missing rows would keep the main folder in use.
- Channels, playlists and the default folder naming the main folder switch to the target before folders move; a failed config write puts the rows and the in-memory default back, so a retry does not read the switch as done.
- The target is the user's name (`change.target`) or `chooseTarget`'s, stored in `detail.target`; Retry and recovery read it and never choose again, since a fresh choice after a move into a named folder would be `Videos`.
- `checkedTarget` refuses `##ROOT##` and `##USE_GLOBAL_DEFAULT##` itself: `validateSubFolderName` accepts both sentinels, and settings switched to one would still name the main folder.
- The TV shows folder is created only when the move names one, and only once nothing uses the main folder. `subfolderModule.create` skips its lock check only for this create (`reorganizing: true`), because the run holds the lock then.
- The library edits use `detail.servers`, recorded before files first move and carried to a Retry: a check made afterwards can read a stale item, sampled before a server rescans, as a folder mounted at the downloads folder.
- A run without a TV shows folder makes no library check before files move (up to 30 s under the lock) and lists no library edits: a library on the whole downloads folder still shows the Videos folder.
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
- When a main folder run stops or its recovery is closed, a row still naming the main folder whose files verifiably moved (`rowsAlreadyMoved`: the repair's own test, read-only) keeps its hold pending; any doubt, a check failing or running out of time included, releases it.
- The reason: that row is stale but its file moved, so the servers' current state is not the video's real one, and ending the hold would lose the watch state to restore.
- An ended hold is never set back to pending: its snapshot may predate a change the user made since, and a revived one re-marked an unwatched video watched with its old date, so auto-removal deleted early.
- A main folder Retry (`detail.retryOf`) only takes over the prior run's PENDING holds of videos now out of the main folder (`takeOverHolds`, run id only), so its result counts their restores.
- Before files move, `recordServerPaths` stores each server's own path for a held video (one untied item matching file and folder); afterwards any other item matching the new path counts as the moved file, whatever the server calls the folder.
- A resumed run records server paths only for the holds it just made: re-recording a moved video would point its hold at the new item, and its watch state would never be restored.
- Without a recorded path, the item must match the current path with more trailing segments than the old path, because between TV shows folders the stale item shares the show, season and file names.
- `watchStatusSync` passes each server's matches through `applyHolds`, which drops downgrades of held rows: until a rescan the server lists the stale item, and the moved one looks new and unwatched.
- A hold is restored when the item at the current path shows at least the held state, or a newer watch. Restored holds are kept, because the echo check below still needs them.
- A push stamps the item with the push time, so a last-watched time within 10 minutes of `last_pushed_at` is that echo, not a watch: the row keeps its play count and last-watched time.
- In that window, an entry showing more than a push leaves (play count above 1, or a position over a played snapshot) is a replay: auto-removal reads only the last-watched time, so a missed replay deletes early. Misreads may only err later.
- A play reported without a time, beyond the baseline (1 on the pushed item, the snapshot's count elsewhere), leaves the row's last-watched time null: auto-removal keeps a played row with no time, and the older date would let it delete.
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
- The main folder result's Check again also re-checks the TV shows folder through its own library check, which scans the same way.
- That check has no timer and ignores folder list events (`refetchOnFolderChange: false`): besides Check again, only a Plex mapping write (`applyPlexMapping`) re-checks it.
- Media server menu names in a move's steps come only from `shared/LibraryCheck/serverMenus.ts` and `libraryTypes.ts`, never from memory; the media server docs quote them, so the app and the docs give the same steps.
- A waiting watch state restore is read again every 30 s only where its lines show (`refreshWatchRestores`, default off; `useReorganizeSummary`): no socket message announces a restore, and `ChannelTvSection` mounts `useReorganizeRun` without them.
- The run's refresh pauses while one of its library edits reads To do: its read would show the edit done, and Check again would then find no transition and never ask the server to scan.
- The review starts a move only from a preview that answers the change on screen (`current`) and posts that preview's echoed `change`: a kept preview may answer an earlier Videos folder name, and the echo carries the server's spelling.
- The review sends `target` only for a name other than the server's choice (`folderKey`), never null: the route refuses null, and an absent target keeps the server's own choice (`Videos 2` beside a TV `__Videos`).
- The main folder review asks one library check of every folder, so a Videos folder name change never asks the media servers again; its steps filter that check to the folders the move fills.
- A main folder move without a TV shows folder stays allowed while only settings name the main folder (`mainFolderNamedBySettings`): the move is what switches them, so `needed` false alone never disables it.
