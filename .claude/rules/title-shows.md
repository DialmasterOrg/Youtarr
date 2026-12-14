---
paths:
  - "server/modules/tvShows/patternCompiler.js"
  - "server/modules/tvShows/titleMatcher.js"
  - "server/modules/tvShows/titleNumbering.js"
  - "server/modules/tvShows/titleShowDrafts.js"
  - "server/modules/tvShows/titleShowStore.js"
  - "server/modules/tvShows/episodeConflicts.js"
  - "server/modules/tvShows/archiveSuppressor.js"
  - "server/modules/tvShows/titlePlanner.js"
  - "server/modules/videoOwner.js"
  - "server/modules/tvShows/titlePreview.js"
  - "server/modules/tvShows/titleRowWriter.js"
  - "server/modules/tvShows/titleShowSaver.js"
  - "server/modules/tvShows/titleEpisodeAssigner.js"
  - "server/modules/tvShows/titleShowService.js"
  - "server/modules/tvShows/titleShowQueries.js"
  - "server/modules/tvShows/showFolderNames.js"
  - "server/modules/tvShows/showPoster.js"
  - "server/modules/tvShows/posterChoice.js"
  - "server/modules/tvShows/posterEpisodes.js"
  - "server/modules/tvShows/posterMarker.js"
  - "server/modules/tvShows/thumbnailFetch.js"
  - "server/modules/reorganize/titlePending.js"
  - "server/modules/reorganize/titleRun.js"
  - "server/modules/titleFilterRegex.js"
  - "server/utils/title-filter-regex.py"
  - "server/routes/tvTitleShows.js"
  - "server/models/tvshowpattern.js"
  - "server/models/tvshowseason.js"
  - "server/models/episodeconflict.js"
  - "client/src/components/ChannelPage/components/TitleShows/**/*"
  - "client/src/components/ChannelPage/hooks/useTitleShows.ts"
  - "client/src/components/ChannelPage/hooks/useTitleShowPreview.ts"
  - "client/src/components/ChannelPage/hooks/useMissingEpisodes.ts"
  - "client/src/components/shared/EpisodeAssign/**/*"
  - "client/src/components/shared/VideoModal/components/VideoEpisodeSection.tsx"
  - "client/src/components/Subscriptions/components/chips/ShowsChip.tsx"
  - "client/src/types/titleShows.ts"
  - "client/src/utils/seasonNumbers.ts"
---

# Shows inside a channel (title shows)

A title show (`tv_shows.kind = 'title'`) is a series inside one TV channel, numbered from its video titles. Users read "show"; "title show", "classification", "conflict" and "pattern id" are code names. Folder layouts are in `.claude/rules/library-folders.md`, moving files in `.claude/rules/reorganize.md`, and the show-only switch's match filters in `.claude/rules/downloads.md`.

## Where shows live

- Only a channel whose own folder is a TV shows folder may change its title shows (409 `NOT_A_TV_CHANNEL`, before drafts are normalized): a show's folder is the channel's TV shows folder, and a Videos channel would write `library_folder: ''`.
- Drafts ignore their own `libraryFolder`, and `followChannel` repoints the channel's title shows, retired ones included, when the channel takes another TV shows folder, so a show never sits outside its channel's library.
- `followChannel` also rewrites a `library_folder` that differs from the target only in case or accents: the database folds both, but on a case-sensitive filesystem the old spelling is a second directory.
- A new title show without a typed folder gets `<channel> - <show>` from `defaultShowFolderName`, decided only on the server (the client shows the preview's answer): two channels' series of one name collided in one folder.
- A draft with an id and no typed folder keeps its stored folder (`folderNamesOf`), so clearing the field never renames the show or moves its files.
- The default must stay a fixed point of the typed path (trim, then `sanitizeShowFolderName`): otherwise the next save, which sends the folder as typed, would rename the show and move its files.
- A restored show goes back to its stored `position` (capped at the list's end), not last: order decides which show takes a title, and a removal keeps the position on the retired row.
- A channel saved as Videos keeps its title shows resting: placement, the show-only switch, `classifyNew` and planned episodes all check `channelTvFolder` first, so they place, filter and classify nothing, and the numbers survive a return to TV.
- Every title show hook checks `hasTvFolders()`, `channelTvFolder` or `hasActiveShows` before any query or Python (the `/getchannels` and folder detail counts ask only for channels `hasActiveShows` names), so an install without title shows pays only the next bullet's reads.
- Accepted reads: the TV Show tab and a TV channel's page request `/tv/shows`; TV channel downloads and plans read `listTitleShows`; with a TV shows folder, each finished download reads `episode_conflicts` once; a stored duplicate's download also reads its conflict, the holder's row and the holder's download.

## Patterns and classification

- Classification (Python `re` over the full title, then numbering) decides which videos belong and their numbers; a show's `--match-filter` only screens channel downloads, since a filter sees no duplicates, held numbers or hand assignments.
- Patterns reach Python only as JSON on stdin; a check or classify call is killed after 15 s. Only that timeout and a `PatternError` carry user-readable text: other rejections may hold stderr with container paths.
- The show preview, per-video episode routes, move preview and show save routes (one shared limiter) take a `createClassificationLimiter` (60 a minute): all but the episode read can start a Python classification; the episode routes take any video id.
- `title-filter-regex.py` catches `ValueError` and `OverflowError` beside `re.error`: `re.compile` raises them for inputs like `a{4294967295}` or `(?a)(?u)x`, which otherwise answered a traceback with container paths or failed the batch.
- Typing `{season}` into a pattern still at the default Fixed season 1 switches it to From the title (never on load): a fixed season ignores the capture, all seasons then collide, and losers not downloaded get ignored.
- Regex patterns refuse backreferences and conditional groups, because the filter form unnames groups and joins a show's patterns, which renumbers them; global flags must lead the pattern, since the filter form scopes them into a group.
- Every compiled regex, filter form, joined show filter and exclude term is compiled in Python before a save or preview: yt-dlp does not catch a bad match-filter regex, and the whole run would end.
- The title planner skips a listed video another channel owns by the owner rule (`videoOwner`), since a move would take that file. An older unclassified download counts as its own only by `unclaimedRows`, as in moves.
- The video dialog's owner for a video with no classification or stored owner is its uploader's `channels` row, else the one `channels` row listing it; with two listers it answers none, as moves do.
- A classification error stores no text, and the API answers `message: null`: Python's message can carry container paths. The client shows its own fixed sentence.
- A new show's editor asks one extra preview, of the channel's other shows, per opening and once after each Save and add another, never for an edit: it counts against the classification limiter, so it must never follow typing.
- Series suggestions read only the unmatched titles of that preview, or of the new show's own preview, so a title another show takes is never offered; a series named like one of the channel's shows is dropped, since the channel has that show. A folder taken elsewhere only the server knows: the preview and the save refuse it.
- Suggestions read `unmatched.titles`, which the preview sends only when asked (`suggestionTitles`, up to 20000), and only a new show's editor asks, its own preview only until a hand edit hides the chips: the listed 500 missed whole series on big channels, and typing must not fetch every title.
- Series named first are detected first, unchanged; the series-named-last pass reads only titles no suggestion took and loses a name clash, so adding it never changes an existing suggestion and a title joins at most one.
- A pattern's reading counts only listed episodes carrying its own `patternIndex` (hand-assigned ones have -1; duplicates and unsupported titles are no episodes), and only from a preview without an error, else a refused pattern keeps a stale count.
- A show keeps at least one pattern: the server refuses an empty list, so the client never removes a show's last pattern.

## Numbering

- The stored holder of a title number keeps it while its title claims it and it is downloaded or available (not removed, not members-only); else the earliest available upload wins, so a re-upload never takes a downloaded episode's number.
- At download, a duplicate takes a title number from a holder holding it through a title-numbered pattern and not downloaded, in one transaction that clears the holder's number first: the rule protects episodes the user has, not an undownloaded holder.
- Hand, order, upload-date and upload-year numbers are never taken. Year seasons also store source `title`, so the holder's pattern is checked, not the source alone.
- "Downloaded" there is the planner's notion plus the running job's `JobVideoDownload` row: the mid-batch Videos row write is best effort, and two copies in one job would otherwise both take the number. A dead job's rows never count.
- The planner is unchanged and must stay a fixed point of what the download swap writes (the holder as a numberless, ignored duplicate), or the next save would undo the swap.
- "Not an episode" rows, and manual rows while their show is active, change only through an override or back-to-automatic, so a pattern edit cannot undo a hand fix; a removed show's manual rows are classified again.
- "Not an episode" is refused unless the video sits in a title show among the drafts, not opted out yet: a channel-show episode would lose its number, and a removed show's row would be written without a show.
- `order` numbers are allocated past `tv_show_seasons.order_high_water`, which only rises, so a number once given is never given again, even after its video left the show.
- Upload-year seasons and upload-time episodes wait as `pending_number` with NULL numbers; the matched title episode is never stored. Download and move number them alike through `titlePending.numberPending`, from the video's info.json.
- A year season is decided only from a download's exact `originalDate`, passed as a number (a string stays pending), never from a listing date, which can be approximate.
- A downloaded video whose waiting number was settled as a duplicate at its download stays a duplicate: the planner lacks the upload time that decided it.
- Rows are written in one transaction; rows changing numbers are first set to NULL, so the unique episode index never sees half a renumbering. Each write matches the planned row, else `ROW_CHANGED` and one replan.
- A listing refresh classifies only its new videos (`classifyNew`) and freezes every other row, so a creator's retitle never renumbers; it never fails the refresh.
- `classifyNew` leaves out new videos whose files would have to move and plans again until none would: planning them would spend `order` numbers and record duplicates of a video that then holds nothing.
- A title episode is date-numbered (eight-digit episode) exactly when its source is `date`, in the row writer, `titlePending` and the post-processor alike, so every path builds the same file stem and an episode in place stays in place.
- A downloaded channel-show episode whose title a show matches as unsupported or as a duplicate keeps its channel-show row and number, so its file stays; the show list's unsupported count, read from rows, misses it.
- A video with a Videos row leaving its title show keeps a numberless `released` row, even while missing (a rescan can find it): for another channel's upload with no stored owner it can be the only tie.

## Duplicates and complete.list

- A downloaded duplicate is never ignored, archived or deleted. It goes to the channel's own show while its holder is downloaded or holds the number another way (else its download takes the number), so two files never carry one episode's name.
- A duplicate not downloaded is ignored (unless the user already did) and its `complete.list` line added. Youtarr records ownership before appending, never claims a line already there, and on release undoes only its own ignore and line.
- `complete.list` is written only while no download job is In Progress (`archiveSuppressor`: after each commit, before each job, at startup), because a channel job counts archive lines from where it started.

## Show posters

- Poster ownership lives in the file, never the database: a JPEG comment marker with a digest of the rest. A database reset or two racing writers cannot orphan a poster, and an edited one becomes the user's.
- Besides a marked poster with a matching digest, only an absent `poster.jpg` or an unmarked copy of the cached channel avatar (what older versions wrote) is Youtarr's; anything else is never replaced.
- Only a regular file can be Youtarr's poster (`lstat` first): a symlink, dangling or pointing at a marked poster, would otherwise be followed or replaced.
- The thumbnail reaches ffmpeg on stdin (`image2pipe`): ffmpeg 5.1 reads a file name containing `%d` as an image sequence, and newer builds refuse `-pattern_type` for small inputs.
- The thumbnail fetch asks only `i.ytimg.com`, for an id checked against `VIDEO_ID_PATTERN`, and follows no redirect, so no stored or typed value can point it elsewhere. Its DNS and pause rules are in `.claude/rules/server-runtime.md`.
- A fetched thumbnail goes straight to ffmpeg, never into the image cache: listings, the trash purge and the RSS feed read a `videothumb-<id>.jpg` there as a downloaded video's.
- The wanted episode is read as one row; the full episode list only for the fallback after a missed thumbnail, a pending tie only upload times decide, or an id no marker can carry. An unchanged poster then costs one small query per save.
- `ensureShowPoster` never rejects, and the post-processor wraps its call as well: a poster is never worth a failed download, save or move.
- The post-processor passes its download to `ensureShowPoster`, because the video's row is written only later: a query alone would miss a new first episode.

## Caches and processes

- `hasActiveShows` is an in-memory set kept only in the server process, loaded at startup with a 15 s retry and updated by committed saves. The post-processor and move plans read `listTitleShows` instead.
- `listTitleShows` includes `patterns` and `seasons` by association alias, so the process must have loaded `models/index.js`, or Sequelize throws "not associated".
- `useTitleShows` reloads at a run's first progress message for its channel and at each final one, not when the move review closes: a show change is saved as its run starts, and a cancelled review changed nothing.
