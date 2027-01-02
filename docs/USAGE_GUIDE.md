# Youtarr Usage Guide

This guide provides step-by-step instructions for common tasks in Youtarr. After completing the [Installation Guide](INSTALLATION.md), use this guide to learn how to use Youtarr's features effectively.

## Table of Contents

- [Download Individual Videos](#download-individual-videos)
- [Subscribe to Channels](#subscribe-to-channels)
- [Import YouTube Subscriptions](#import-youtube-subscriptions)
- [Subscribe to Playlists](#subscribe-to-playlists)
- [Configure Automation](#configure-automation)
- [Configure SponsorBlock](#configure-sponsorblock)
- [Enable Download Notifications](#enable-download-notifications)
- [RSS Feeds](#rss-feeds)
- [Re-download Missing Videos](#re-download-missing-videos)
- [Rescan Files on Disk](#rescan-files-on-disk)
- [Organize Channels with Multi-Library Support](#organize-channels-with-multi-library-support)
- [Moving Existing Downloads](#moving-existing-downloads)
- [Shows inside a channel](#shows-inside-a-channel)
- [Browse and Filter Channel Videos](#browse-and-filter-channel-videos)
- [Find Videos on YouTube](#find-videos-on-youtube)
- [Preview and Play Videos](#preview-and-play-videos)
- [Track Watch Status from Media Servers](#track-watch-status-from-media-servers)
- [External Access with API Keys](#external-access-with-api-keys)
- [Content Ratings](#content-ratings)

## Download Individual Videos

Download specific YouTube videos manually without subscribing to channels.

To queue videos while you browse YouTube instead, set up the **Send to Youtarr** bookmarklet or a phone shortcut. A tip on the Manual Download page links to its setup page; see [External Access with API Keys](#external-access-with-api-keys).

Video listings and the video preview show **Queued…** while a known video is waiting and **Downloading…** while it is being prepared, transferred, or post-processed. Busy videos cannot be selected for another download. Status updates automatically across tabs, including when an individual video finishes within a larger batch.

Scheduled channel sweeps discover videos as they run, so per-video activity appears once yt-dlp identifies the video. Explicit selections, playlist downloads, and channel **Download all** can show their known queued videos immediately.

A video of a channel saved as a TV show is saved as an episode (of the channel's own show or one of its shows), also when you queue it from Manual Download, Find Videos on YouTube, a playlist or the Videos page, unless you pick a folder in **Override Destination**, which saves it as a regular video there. For such an episode, Youtarr changes an MP3 download type to video when it already knows the video's channel: from a playlist, the Videos page or a Manual Download URL it usually does. It does not for a video a second channel uploaded (an artist's VEVO or Topic channel) that Youtarr saved as a regular video, when you download it again from the Videos page, nor for a playlist video whose channel the playlist's list did not name, nor for a Find Videos on YouTube result it has never listed. When it does not, the MP3 is saved in the season folder, where TV libraries do not show it; a video of the episode already there is kept.

1. **Navigate to the Downloads page**
   - Click "Downloads" in the navigation menu

2. **Paste YouTube URLs**
   - Paste a single YouTube URL into the field and press **Enter** or click the **+** icon to add it
   - Repeat for each video you want to queue
   - Every URL is validated and previewed with video metadata before it is added

3. **Customize download settings** (optional)
   - Choose a specific resolution for this download, or leave it at the default to use your global quality setting
   - Use the **Video File Structure** select (under **File Structure Override**) to force flat files (no video subfolders) or individual video subfolders for this download; the default applies each channel's own settings
   - Turn on **Protect this download from auto-removal** to mark every video in this download as Protected, so automatic removal never deletes it. To have the switch start on, enable **Protect manual downloads** in **Settings -> Core -> Downloads**

4. **Click "Start Download"**
   - The download will begin immediately
   - Progress is displayed in real-time
   - You can continue using Youtarr while downloads run in the background

## Subscribe to Channels

Subscribe to YouTube channels to automatically download new videos as they're published.

1. **Go to the Channels & Playlists page**
   - Click "Channels & Playlists" in the navigation menu

2. **Add a channel**
   - Paste the channel URL or @handle into the **Search or add a channel** field, then click the **Channel** button (or press Enter)
     - Examples:
       - `@MrBeast`
       - `https://youtube.com/@MrBeast`
       - `https://www.youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA`
   - The same field searches the channels you already have: type part of a name and the list below narrows as you type. Enter adds only a URL or an @handle; a plain word such as `MrBeast` is treated as a search until you click **Channel**.
   - When a name matches none of your channels, click **Find on YouTube** to search YouTube for it.
   - Youtarr looks the channel up on YouTube (this can take a few seconds), then opens the **Add channel** dialog with the usual defaults filled in:
     - **Auto Downloads**: a toggle for each tab the channel has (**New Videos**, **New Shorts**, **New Live/Streams**)
     - **Video Quality**, **Download Type** (Video Only, Video + MP3, or MP3 Only), and **Subfolder**
     - With a TV shows folder chosen in Settings -> Core -> **Folders** under **New channels start as** ("Preselected when you add a channel; you can still change it there. Channels you already have, playlists and imported subscriptions are not affected."), **Subfolder** opens on that folder and reads "Saved as a TV show (season folders and episode NFO files)." Pick another folder to save the channel as Videos. A channel that already has downloads, saves MP3, has its own folder choice, or is already subscribed opens as before. While the setting names a TV shows folder, **Manage Subfolders** marks it "New channels start here" and it cannot be deleted; the delete dialog on **Settings -> Library folders** says "New channels start as TV shows in this folder. Choose another one in Core settings first."
   - Click **Continue** to keep the defaults or your changes. The channel joins the list as a pending addition; use its edit (pencil) button to change these settings before saving.
   - A channel you subscribed to before comes back with its saved settings filled in.
   - Click **Save Changes** to subscribe. Filters, ratings, and auto-removal are set later from the channel page.

3. **Queue downloads when you're ready**
   - Newly added channels wait until you run a channel download or a scheduled cron cycle
   - Go to **Downloads -> Manual Download**, switch to the **Channel/Playlist Downloads** tab, and click **Download new from all channels/playlists** to fetch the latest videos immediately
   - The dialog lets you override resolution/video count for that run; otherwise the global defaults apply

4. **Configure channel-specific settings** (optional)
   - Click on a channel to open its detail page
   - Click **Open in YouTube** next to the channel name to open the channel on YouTube in a new tab
   - Click **Edit** (the gear button) in the **Channel Settings** bar to open channel settings. The dialog has six tabs:
     - **General**:
       - **Subfolder**: pick or create a subfolder to organize channels into separate media libraries (e.g., `__kids`, `__music`); the picker has an inline **Add Subfolder** action for new names
       - **Resolution Override**: a **Channel Video Quality Override** that takes precedence over the global setting
       - **Video File Structure**: download videos directly into the channel folder (flat) or into individual video subfolders (see [Folder Structure](YOUTARR_DOWNLOADS_FOLDER_STRUCTURE.md))
       - **Auto Downloads**: separate toggles for **New Videos**, **New Shorts**, and **New Live/Streams**. These only take effect while the global **Automatic downloads** toggle in Settings -> Core -> **Downloads** is on.
     - **Filters**: duration limits and a title regex to control which videos auto-download
     - **Ratings**: a default content rating for this channel's downloads
     - **Tags**: custom tags that can be automatically added to downloaded videos separated by '|'. This applies only to videos downloaded in the future.
     - **Auto-Removal**: **Protect this channel from auto-removal**, or use **Always keep newest downloads** to keep the channel's newest N downloads out of automatic cleanup (see [Configure Automation](#configure-automation))
     - **TV Show**: save the channel as Videos or as a TV show, and manage its shows (see [Moving Existing Downloads](#moving-existing-downloads) and [Shows inside a channel](#shows-inside-a-channel))

### Channel playlist file (.m3u)

Enable "Generate channel playlist file (.m3u)" in a channel's settings to have
Youtarr write a `<Channel Name>.m3u` playlist at the top of that channel's
folder, listing every downloaded video (oldest first by default, or newest
first). A channel whose Download Type is **Video + MP3** gets two files:
`<Channel Name>.m3u` lists the videos and `<Channel Name> (MP3).m3u` lists the
MP3s, each with only the items that have that file. Jellyfin and Emby import
the file automatically as a playlist, but
only from certain library types (Jellyfin: "Mixed Movies and Shows" or Music,
Emby: "Mixed Content"); in a Movies-type library (the current
recommendation) the server ignores the file, though it still opens in any
`.m3u`-capable player such as VLC, mpv, or Kodi. See the
[Jellyfin](media-servers/jellyfin.md#channel-playlist-files-m3u) and
[Emby](media-servers/emby.md#channel-playlist-files-m3u) guides for the
library-type tradeoff. The file updates after downloads and deletions and
refreshes after the scheduled file rescan; files deleted outside
Youtarr drop out of the playlist at the next refresh.
Turning the setting off (or unsubscribing from the channel) deletes the file,
and the `(MP3)` file with it. Changing the Download Type away from Video + MP3
removes the `(MP3)` file.

## Import YouTube Subscriptions

Bulk-import channels from your existing YouTube subscriptions instead of adding them one at a time. Youtarr supports two import methods: a Google Takeout CSV file or a one-time cookies file upload.

1. **Open the import page**
   - Go to the Channels & Playlists page
   - Click the **Import** button

### Method 1: Google Takeout CSV

Export your subscription list from Google and upload the CSV file. This method does not require sharing any login credentials, but the export can take 24-72 hours to arrive.

1. **Export your subscriptions from Google Takeout**
   - Go to [takeout.google.com](https://takeout.google.com/) and sign in
   - Click **Deselect all** to clear pre-selected data products
   - Scroll down to **YouTube and YouTube Music** and check its checkbox
   - Click the **All YouTube data included** button that appears
   - In the panel that opens, click **Deselect all**, then check **only** the **subscriptions** checkbox
   - Click **OK**, then **Next step**
   - Choose **Export once**, keep the file type as ZIP, and click **Create export**
   - Wait for the email from Google (can take 24-72 hours), download the ZIP, and extract it

2. **Upload the CSV**
   - On the import page, select the **Import Using CSV** tab
   - Click **Choose File** and select the file at: `Takeout/YouTube and YouTube Music/subscriptions/subscriptions.csv`
   - Click **Upload & Preview**
   - To build the file by hand instead, use **Download an example CSV** on the same tab. It has the three Takeout columns (`Channel Id,Channel Url,Channel Title`). Every row needs the channel ID (it starts with `UC`); rows without one are skipped. On YouTube, open the channel's About panel, then **Share channel** -> **Copy channel ID**.

### Method 2: Cookies File

Fetch your subscription list directly from YouTube using a cookies file. This is faster than Google Takeout since there is no waiting period.

1. **Export your cookies**
   - Install a browser extension such as [Get cookies.txt LOCALLY](https://chromewebstore.google.com/detail/get-cookiestxt-locally/cclelndahbckbenkjhflpdbgdldlbecc)
   - Open YouTube in a browser where you are logged into the account you want to import from
   - Use the extension to export your cookies to a `.txt` file

2. **Upload the cookies file**
   - On the import page, select the **Import Using Cookies** tab
   - Click **Choose File** and select your exported cookies `.txt` file
   - Click **Upload & Preview**

> **Privacy note:** Your cookies are used only once to fetch the subscription list and are deleted immediately afterward. They are never saved to disk or stored in the database.

### Reviewing Channels

After uploading, Youtarr displays a review table with all discovered channels.

- Each channel shows a thumbnail and name
- Channels you are already subscribed to are marked with an "already subscribed" badge and cannot be selected
- Use the **Select all** / **Deselect all** buttons (or the header checkbox) to quickly toggle the entire list
- Click the settings icon (gear) on any channel row to configure per-channel settings before importing:
  - **Auto-download enabled** - toggle automatic downloads on or off
  - **Video quality** - set a quality override (720p through 2160p, or use the global default)
  - **Download type** - choose Videos, Shorts, or Livestreams
  - **Subfolder** - assign the channel to a subfolder for multi-library organization
  - **Content rating** - set a default content rating (G, PG, PG-13, R, NC-17)
- Use the **Enable auto-download** / **Disable auto-download** button to toggle auto-download for all selected channels at once

When you are satisfied with your selections, click **Import selected** to begin.

### Import Progress

Once the import starts, Youtarr processes the selected channels as a background job.

- A progress bar and per-channel status list update in real time
- Each channel shows a success, error, or skipped icon as it completes
- You can click **Cancel Import** at any time to stop the job; channels already imported are kept
- If you navigate away from the import page, a banner appears at the top of the Channels & Playlists page showing overall progress with a **View details** link to return to the full progress view

### Error Handling

Individual channel errors (for example, bot detection or network timeouts) are displayed inline next to the affected channel. They do not stop the rest of the import. After the job finishes, the final status will read "Complete with Warnings" if some channels failed, so you can review which ones need attention.

## Subscribe to Playlists

Subscribe to a YouTube playlist and Youtarr tracks its videos, downloads them, and mirrors the playlist into Plex, Jellyfin, and Emby as a native playlist. It also writes a standard `.m3u` file so any other player can open the list.

### Add a playlist

1. **Go to the Channels & Playlists page**
   - Click "Channels & Playlists" in the navigation menu
   - Switch to the **Playlists** tab

2. **Paste a playlist URL**
   - Paste a playlist link such as `https://www.youtube.com/playlist?list=...` into the field, then click the **Playlist** button (or press Enter)
   - The **Add playlist** dialog opens and fetches a preview: the title, channel, thumbnail, and video count
   - If you opened the dialog without a URL first, paste the link inside it and click **Fetch info**

3. **Choose settings and subscribe**
   - Below the preview, set **Automatically download new videos**, **Video Quality**, **Download Type**, and **Default Subfolder**. Automatic downloads only pick up videos added to the playlist from now on; choose existing videos to download from the playlist's detail page.
   - The dialog shows which media servers the playlist will sync to. If you haven't connected any, the videos still download and a `.m3u` file is still written; you just won't get a native server playlist.
   - Click **Subscribe**. Youtarr pulls in the video list and opens the playlist's detail page.
   - A playlist you subscribed to before is restored with its saved settings, shown read-only in the dialog; change them from the playlist page afterwards. If you're already subscribed, the dialog offers **Go to playlist** instead.

> Click the **?** icon on the Playlists tab for an in-app summary of how playlists work.

### Private playlists

Public and unlisted playlists need no setup. A private playlist, including **Watch Later** (`https://www.youtube.com/playlist?list=WL`) and **Liked videos**, only works with [cookies](CONFIG.md#cookie-config) from the YouTube account that owns it. With cookies enabled, Youtarr sends them on every playlist refresh, the same way it does for channel listings.

YouTube answers "The playlist does not exist" for a private playlist when the request is signed out, and also once the cookies expire. If a private playlist that used to refresh starts failing with that message, run **Test cookies** in Settings and upload fresh cookies if the test fails.

**Note:** Watch Later and Liked videos belong to one account, so they need that account's cookies. YouTube can restrict accounts it sees used with tools like yt-dlp, which is why Youtarr otherwise recommends a throwaway account for cookies. Using your main account is your call.

Cookies from an account you keep using in a browser can stop working very quickly: YouTube rotates the session as the browser uses it, which leaves the exported copy stale. Export them from a private window that you close right after exporting, and expect to re-export from time to time. See [Test Cookies Says Not Signed In](TROUBLESHOOTING.md#test-cookies-says-not-signed-in).

### Where the videos are saved

Playlists don't get their own folder. Each video is saved under the channel that uploaded it, so a playlist that pulls from five channels lands in five channel folders.

- If you're already subscribed to that channel, the video uses that channel's subfolder and quality settings.
- If you're not, the video uses the playlist's default subfolder (your global default unless you change it), and Youtarr creates a hidden channel record behind the scenes to keep future downloads organized.

The same video never downloads twice just because it shows up in a playlist.

Private and deleted videos can't be accessed, so Youtarr leaves them out of the list and never downloads them. The video count reflects only the videos Youtarr can see. Members-only videos download only when cookies from an account that is a member of the channel are set up; see [Members-Only Videos](CONFIG.md#members-only-videos).

### The playlist detail page

Open a playlist to manage it:

- **Open in YouTube**: opens the playlist on YouTube in a new tab.
- **Refresh from YouTube**: re-fetches the live playlist, updates the video list, then re-syncs and rewrites the `.m3u`. It doesn't download anything.
- **Download all N videos**: shows the eligible count and downloads every tracked video you have not previously downloaded. Videos the playlist's download filters skip are left out of the count and the download. A settings dialog lets you confirm resolution and other options first.
- **Auto-download new videos**: first enable refreshes the playlist and defaults to following future additions only. You can also preview and select an existing batch during setup. Later runs download newly discovered entries wherever they appear, even when the video itself is old. Your global per-run download count applies to new discoveries. Each scheduled run can also retry up to the same number of older saved selections, starting with those attempted least recently. Extra entries wait for later runs; neither allowance borrows unused slots from the other. Already queued or downloading videos do not take another slot. Pause/resume preserves tracking (see [Configure Automation](#configure-automation)).
- **Choose existing videos**: select up to a chosen count by newest publication date, beginning of playlist, or end of playlist. Review the titles and adjust checkboxes before queuing. Videos the download filters skip are not preselected, but you can check them. Missing publication dates require a positional or manual choice. This works for existing playlists too and preserves automatic tracking. Selected older videos remain eligible for retry while auto-download is enabled and a starting point exists.
- **Follow from now** (in Playlist settings): refreshes the playlist and skips its current undownloaded backlog, including saved batch requests, after confirmation. This preserves whether automatic downloads are running or paused. Files and already queued downloads are kept.
- **Playlist settings**: set a subfolder, resolution, download type, and default rating for this playlist. A video's own channel settings take precedence; these apply when the channel has no override. The download type also decides whether the playlist syncs to media servers as a video or music playlist (see [Switching a playlist's download type](MEDIA_SERVER_PLAYLISTS.md#switching-a-playlists-download-type)).
- **Download filters** (in Playlist settings): a minimum and maximum duration and a title filter that decide which videos Youtarr picks by itself. See [Playlist download filters](#playlist-download-filters).
- **Sync chips**: one per media server. Click to enable or disable sync for that server, or click an unconfigured server to jump to its settings.
- **Public on media servers**: makes the playlist visible to other users on Jellyfin and Emby. Plex playlists are always created under one account and shared manually, so this setting doesn't affect Plex.
- **Sync now** and **Rebuild .m3u file**: push the current state to your servers or regenerate the `.m3u` on demand. Sync runs in the background and can take a minute or two while your media server's library scan finishes.

In the video list you can sort by playlist order, reverse order, discovery time, download time, or newest publication date, filter by download state with the **Show** control (All videos / Downloaded / Not downloaded), filter by watch status with the **Watched** control (see [Track Watch Status from Media Servers](#track-watch-status-from-media-servers)), ignore videos you don't want (each video has an **Ignore** / **Unignore** button), and select videos to act on: **Download** fetches the selected videos that aren't on disk, **Ignore** ignores the selected videos that aren't ignored yet, and **Delete** removes the selected downloaded videos from disk (after a confirmation). Videos whose file was deleted after downloading count as not downloaded.

An ignored video is skipped by auto-downloads and by **Download all**; you can still download it by selecting it yourself. It is also left out of the playlist's `.m3u` file and synced server playlists, even if you download it later. Ignoring a video that is already downloaded removes it from both and leaves the file on disk, so **Ignore** asks for confirmation when the selection includes videos that are listed there (downloaded ones, and ones whose file has gone missing). The `.m3u` file and server playlists update by themselves about half a minute after your last ignore or unignore, or as soon as you leave the playlist page, so a run of changes costs one sync.

Discovery means when Youtarr first saw a video in this playlist; it is not the date the owner added it on YouTube. Downloading never changes discovery order. Videos discovered in the same refresh share a timestamp and use playlist order as a tie-break. Publication dates stay visible in every sort, including in the existing-video review list. Sorting by discovery or download time shows that date below Published in both the desktop table and cards on narrower screens. The Downloaded line is omitted for videos without a local file. Tap or click a discovery or download date to expand its full timestamp. Missing dates display as Unknown and sort last. Sorting the page or changing media-server playback order never changes automatic download eligibility.

**Upgrade note:** Playlists with an existing tracking cutoff keep it. Older playlists with auto-download enabled but no saved cutoff start following future discoveries on their first successful scheduled refresh; they no longer seed an automatic batch from the old playlist contents. Use **Choose existing videos** to request that backlog or correct an unwanted initial batch. Only an explicit starting-point reset discards outstanding saved batch requests; first-time initialization preserves them. Successful downloads clear their own requests.

Automatic following supports playlists with **up to 5,000 entries**, including unavailable entries YouTube reports. Larger playlists cannot establish a starting point with the current fetch limit; retrying will not remove that limit. New setups never infer recency from playlist position. Youtarr checks a separate playlist metadata total against the fetched entries before saving a starting point. If the total is missing, conflicting, or the listing is incomplete, the starting point stays unchanged and setup can be retried later. Unverified listings also cannot remove previously tracked entries. A refresh already in progress must finish before another setup attempt.

If an older auto-enabled playlist cannot establish its first starting point, Youtarr still tries to refresh its visible list. An incomplete snapshot leaves automatic downloads waiting with a header notice and retries on scheduled runs. A playlist over the limit has auto-download turned off with a persistent explanation. Neither fallback stamps a starting point or clears saved requests. A successful setup clears the notice.

Subscribing or restoring can succeed even when following setup cannot finish. The subscription is kept and the page shows a warning; size/completeness failures turn auto-download off so you can retry setup deliberately. If another refresh is already running, the saved auto-download setting is kept.

The full explicit selection queues immediately, outside the scheduled allowances. Selections are saved for scheduled retry only when auto-download is enabled and a starting point exists. Otherwise, a queue failure is reported so you can retry the selection yourself.

For example, with a limit of **3**, a scheduled playlist run can queue up to **3 new discoveries plus 3 older saved retries**. A requested video discovered after the starting point uses only the discovery allowance. Discovery jobs queue first, followed by separately labelled **Saved playlist retries** jobs (download settings can split either group into several jobs). Unsuccessful older requests rotate so they cannot occupy every retry slot forever. Requests with no recorded attempt time join the same bounded pool; accumulated selections do not all requeue at once.

### Playlist download filters

Playlist settings has a **Download Filters** section with a minimum duration, a maximum duration, and a title filter. They apply whenever Youtarr picks the videos: automatic downloads, **Download all**, and the suggested selection in **Choose existing videos**.

Filters never hide anything. A video that does not pass stays in the playlist's video list with a **Filtered** status, and it downloads normally when you select it yourself. A video already on disk stays in the `.m3u` file and in synced media server playlists whether or not it passes.

- **Durations** are in minutes. A maximum entered here includes its whole final minute (a 10 minute maximum keeps a 10:59 video); a maximum set through the API is an exact number of seconds. A video whose length YouTube did not report is skipped while a duration limit is set.
- **Title filter** is a Python regular expression searched anywhere in the title, the same syntax as a channel's title filter. It is case sensitive unless the pattern starts with `(?i)`. For example, `(?i)full episode` keeps only titles containing "full episode", and `(?i)^(?!.*trailer).*` keeps everything except titles containing "trailer".
- **Preview filters** checks the values you have entered against the playlist before you save. It shows how many videos match and lists the most recently discovered ones.

A playlist's filters are separate from channel filters: a channel's filters do not affect what a playlist downloads, and a playlist's filters are not copied to the channels its videos come from.

Changing a filter takes effect on the next run and never deletes or re-downloads anything. Loosening or removing a filter makes videos discovered since the starting point eligible again, so they download over the next automatic runs; the preview tells you how many. To skip them instead, save the filters and then use **Follow from now**.

If a saved title filter cannot be evaluated, the playlist page shows a warning and Youtarr holds automatic downloads and **Download all** for that playlist until the filter is fixed. Videos you select yourself still download.

**Upgrade note:** before this version a playlist's title filter could only be set through the API, where it was a JavaScript regular expression matched without regard to case, and it removed non-matching videos from the list. Existing patterns get `(?i)` added so they keep ignoring case. A pattern that used JavaScript-only syntax, such as a named group written `(?<name>...)`, is not valid in Python: the playlist page shows the warning described above until you rewrite it (`(?P<name>...)` in that case). Python also reads `\d`, `\w` and `\b` as covering every script, where JavaScript covered only unaccented Latin letters and the digits 0-9, so a pattern using them can match a title it used to skip, such as one with full-width digits or accented letters; **Preview filters** shows what an existing pattern matches now. On the next refresh the videos they used to hide appear in the list as **Filtered**.

The header shows how many eligible selected videos are still undownloaded, including ones queued or downloading. This count is not a failure count. Attempt times record scheduling, not successful downloads or failure diagnoses. A skipped, terminated, or unsuccessful attempt keeps its request. Successful downloads and starting-point resets clear request flags; ignored or unavailable videos are excluded from retry selection. Repeated failure outcomes and automatic retry suspension are not tracked per playlist entry yet.

### Playlist files (.m3u)

For every playlist you subscribe to, Youtarr writes a `.m3u` file into a `__playlists__` folder next to your videos. It uses relative paths, so it keeps working if you move your library, and it's written whether or not you've connected a media server. The file lists every item you've actually downloaded, in playlist order: one entry each, using the file that matches the playlist's Download Type (the MP3 for MP3 Only playlists, the video file otherwise) and falling back to the other format so nothing is dropped. Any player that reads `.m3u` (VLC, mpv, Kodi, and most media servers) can open it.

A **Video + MP3** playlist gets two files instead, so a music player is not handed video files: `<playlist title>.m3u` lists the videos and `<playlist title> (MP3).m3u` lists the MP3s. Neither falls back to the other format, so an item downloaded as only one of the two appears in just that file. The `(MP3)` file is written once at least one MP3 exists, and it is removed when you change the playlist's Download Type to Video Only or MP3 Only. Both files are rewritten after each download or deletion, and on demand with **Rebuild .m3u file** on the playlist page.

### Syncing to Plex, Jellyfin, and Emby

Connect a media server under Settings first, then turn on sync for the playlists you want. A video has to be in your media server's library before it can be added to the synced playlist, so a fresh download might take a scan cycle to show up.

Playlists set to **MP3 Only** sync as music playlists; your server needs a music-type library that includes the Youtarr output directory. The playlist's Download Type setting decides its media-server playlist type, so changing it later switches the synced playlist too. See [Audio-only playlists](MEDIA_SERVER_PLAYLISTS.md#audio-only-playlists) and [Switching a playlist's download type](MEDIA_SERVER_PLAYLISTS.md#switching-a-playlists-download-type).

For per-server setup (API keys, user IDs, the Plex playlist visibility scope), the public/private model, and how Youtarr handles playlist changes, see [Media Server Playlists](MEDIA_SERVER_PLAYLISTS.md).

## Configure Automation

Set up automatic downloads on a schedule so Youtarr checks for new videos periodically.

1. **Visit the Settings page**
   - Click "Settings" in the navigation menu

2. **Set download schedule**
   - Open **Settings -> Scheduling** and find **Automatic downloads**
   - Pick how often the cron job should run (defaults to hourly)
   - Choose a preset interval, a daily time, or a custom cron expression
   - For in-depth field descriptions (and manual edits via config.json), see [Configuration Reference](CONFIG.md)

3. **Choose video resolution**
   - On **Settings -> Core**, enable automatic downloads and choose your preferred maximum resolution
   - Options range from 360p up through 2160p (4K); YouTube provides the best quality available up to that limit

4. **Configure download limits** (optional)
   - Set maximum number of new videos to download per channel refresh

5. **Enable Automatic Video Removal** (optional)
   - Open **Settings -> Auto Removal** and toggle "Enable Automatic Video Removal"
   - Turn on one or more removal rules; videos are removed when they match any enabled rule:
     - **Old videos**: **Delete videos older than** a set number of days
     - **Watched videos**: **Remove watched videos** once your media servers report them watched (see [Track Watch Status from Media Servers](#track-watch-status-from-media-servers)); you can add a **Wait after last watch** delay and a **Minimum time since download** so fresh downloads aren't removed right away
     - **Low disk space**: delete the oldest videos **When free space falls below** a threshold
     - **Total size of downloads**: delete the oldest videos **When downloads total more than** a size, for example to stay under a cloud storage quota
   - Some videos are always kept, no matter which rules match:
     - Videos you've marked as Protected, including downloads you started with **Protect this download from auto-removal** turned on
     - The newest N downloads, if you set **Keep this many newest downloads**
     - Videos from channels you've shielded in that channel's **Auto-Removal** settings tab (full protection or the channel's own keep-newest count)
   - **Use "Preview Automatic Removal"** to simulate deletions before saving
     - This shows you exactly which videos would be deleted without actually removing them
     - Highly recommended before enabling auto-cleanup

6. **Pause downloads when storage is full** (optional)
   - Open **Settings -> Storage Limits**
   - **Pause when downloads total more than** a size, and/or **Pause when free space falls below** a size
   - While paused, new downloads are refused, queued downloads wait, and a banner explains why; you also get a notification when downloads pause and when they resume
   - Limits are checked between download jobs: a job already running finishes all of its videos, so storage can go past a limit until it ends
   - Downloads resume automatically once storage is back within your limits (for example after Auto Removal frees space)

7. **Save configuration**
   - Click "Save" to apply your settings
   - Changes take effect immediately for the next scheduled run

## Schedule Maintenance

Open **Settings -> Scheduling** to change when automatic video cleanup, library repair, session cleanup, filesystem rescanning, or yt-dlp updates run. Watch-status sync and automatic downloads are configured on the same page. Existing feature pages include an **Edit schedule** link. Any task can be set to run as often as every 15 minutes, but for tasks other than automatic downloads the page warns you why that is rarely a good idea; the choice is still yours.

For example, if your server is off overnight, change **Automatic video cleanup** from 02:00 to 18:00 and save. This updates future runs; saving does not immediately delete videos. Configure removal rules and preview deletions on **Settings -> Auto Removal** as before.

The page shows the server timezone. Times and interval presets follow that clock, regardless of your browser's timezone. Configure the server timezone through `TZ` and restart the deployment if it needs changing. Youtarr must be running at the scheduled time; missed runs are not replayed. Startup library repair and filesystem rescanning still run independently of their schedules.

Each task is a row you can expand. The collapsed row shows the task's status, its schedule in words, when it runs next, when it last ran and whether that failed, and how long that run took, so you can check every task at a glance. If the latest run was skipped, the row shows how long the run before it took instead; a run cut short by a server restart shows **Interrupted ... by a server restart**, since there is no end time to measure. For automatic downloads the run covers the whole update, from checking for new videos until the last download (retries included) finishes, and its result counts the videos downloaded, failed, and skipped; any failed video marks the run **Partly failed**. If a storage limit pauses downloads partway, the run ends there and says how many queued jobs will run when downloads resume. A summary line at the top counts running tasks and failures and names the next run. A pulsing dot and a **Running** label mark a task that is running now; **Off** marks one whose feature is switched off, and **Unsaved** a schedule you changed but have not saved yet. Expand a row for its description, the full result of its last run (for example "completed: Deleted 12 videos and freed 8.10 GB" or "failed: Permission denied"), a link to where its feature is turned on, and the schedule editor. **Edit schedule** links from other settings pages open the matching row. If a run is still going when its next time comes around, that occurrence is skipped and recorded as such. Times on this page are in the server timezone, and the page keeps itself up to date while it is open.

Each task has a **Run now** button that starts it immediately with your saved settings (on phones it is a play icon). If Run now is greyed out, the row says why in a few words and the expanded row explains in full: the task is already running, its feature is turned off (use the link on the card to turn it on, then save), downloads are paused (by a storage limit, or because the downloads folder looks unavailable), or, for channel video counts, the check for new videos and the cookie check, it ran less than 15 minutes ago, in which case the card shows when you can run it again. Automatic downloads can be run now even while they are turned off; the switch only stops the schedule. Running automatic video cleanup asks you to confirm, because it permanently deletes the videos your removal rules match.

While a scheduled task other than automatic downloads is running, a clock icon with a pulsing dot appears in the top bar next to the download indicator. Hover it to see which task is running, or click it to open **Settings -> Scheduling**.

## Configure SponsorBlock

Automatically remove or mark sponsored segments, intros, outros, and other unwanted content using the crowdsourced [SponsorBlock](https://sponsor.ajay.app/) database.

1. **Go to Settings -> SponsorBlock**

2. **Enable SponsorBlock**
   - Toggle the "Enable SponsorBlock" switch

3. **Choose action**
   - **Remove segments entirely**: Cuts out selected segment types from the video file
   - **Mark as chapters**: Adds chapter markers so you can skip manually (doesn't modify video)

4. **Select which types of segments to handle**
   - **Sponsor**: Paid promotions and sponsorships
   - **Intro**: Intro sequences and animations
   - **Outro**: End cards and credits
   - **Self Promotion**: Creator promoting their own products/services
   - **Interaction Reminder**: "Like and subscribe" requests
   - **Music: Non-Music Section**: Non-music in music videos
   - **Preview/Recap**: Recaps of previous episodes
   - **Filler**: Tangential content not related to main topic

5. **Save configuration**
   - All new downloads will automatically process selected segments
   - Existing videos are not retroactively processed

## Enable Download Notifications

Get notified when new videos finish downloading. Notifications are delivered through [Apprise](https://github.com/caronc/apprise/wiki), so you can use Discord, Slack, Telegram, email, Pushover, Gotify, ntfy, Matrix, and many other services.

1. **Get a notification URL for your service**
   - Discord example: in Discord, go to Server Settings -> Integrations -> Webhooks, click "New Webhook", choose the channel, and copy the webhook URL. You can paste the `https://discord.com/api/webhooks/...` URL as-is or use the `discord://webhook_id/webhook_token` form.
   - Other services: see the [Apprise URL formats](https://github.com/caronc/apprise/wiki) for your service.

2. **Open Youtarr Settings -> Notifications** and turn on **Enable Notifications**

3. **Add the service**
   - Optionally enter a **Name** (for example "Discord - Gaming Server")
   - Paste the URL into **Notification URL**
   - Click **Add Service** (or press Enter). A URL left in the field without clicking Add Service is not saved.
   - Repeat for as many services as you like

4. **Save configuration**

5. **Test the notification**
   - Click the test button (paper-plane icon, "Send test notification") next to the service
   - Check the service for the test message

**Note**: Download notifications are sent when a run downloads at least one new video, or when a run fails with a diagnosed cause or stops early. They are batched: a scheduled download run sends one summary covering all of its channels and playlists, not one message per video. Youtarr also sends notifications when automatic cleanup deletes videos, when downloads pause or resume because of a storage limit or because the downloads folder looks unavailable, and once when your YouTube cookies stop working (see [Cookie Check and Notification](CONFIG.md#cookie-check-and-notification)).

## RSS Feeds

Youtarr can publish a private RSS feed of the videos it has downloaded, so you can see what's new in your RSS reader instead of getting a notification for each download run. The feed is off by default, and it doesn't change your notifications.

1. **Open Youtarr Settings -> RSS Feeds** and turn on **Enable the download feed**

2. **Save configuration**

3. **Copy the feed URL** and add it to your RSS reader

Each downloaded video is one item in the feed, newest first, with its thumbnail, title, channel, length, upload date and the start of its description. New videos appear shortly after they finish downloading. Failed downloads aren't listed, and deleted videos drop off the feed.

You can also choose:

- **Videos in the feed**: how many of the newest downloads the feed lists (50 by default)
- **Clicking an item opens**: YouTube, this Youtarr, or a custom link such as your media server. A custom link uses `{youtubeId}` for the video ID.
- **Include**: videos, Shorts and livestreams

**Keep the URL private.** RSS readers can't log in, so the URL contains a long random secret, and anyone with the URL can see your video titles, descriptions and thumbnails (but not the video files). An online reader also stores what it fetches, and a reverse proxy can record the URL in its logs. If the URL gets out, click **Create new URL**: the old URL stops working right away, and you'll need to add the new one to your reader.

**Things to know:**

- Online readers like Feedly need to reach your Youtarr over the internet. A reader on your home network doesn't.
- If you use a login proxy like Authelia or Cloudflare Access, add an exception for the `/feeds/` path, because a reader can't get past the login page. See [the API key instructions](API_INTEGRATION.md#cors-error--blocked-by-external-auth-cloudflare-zero-trust-authelia-etc) for how to add one, using `/feeds/` as the path. Youtarr checks the secret in the URL even with `AUTH_ENABLED=false`, so this exception is safe in both setups.
- Re-downloading a video won't show it as new in most readers, because it's still the same feed item.
- Big "Download all" jobs show up in the feed too. The feed still only lists the newest videos, up to your limit.
- The feed doesn't contain the video files, so readers won't download them.

## Re-download Missing Videos

Videos can become "missing" if they're manually deleted from disk. This feature helps you recover them by fetching the file from YouTube again. The same flow also works for videos still on disk (the new download replaces the existing file, which is handy for upgrading quality); videos that have been removed from YouTube are skipped automatically.

> **Note**: If the file still exists somewhere (you moved it, renamed its folder, or converted it to a different format), use [Rescan Files on Disk](#rescan-files-on-disk) instead. Rescan reconciles Youtarr's database with what's already on disk without re-downloading.

Youtarr tells two kinds of gone-from-disk videos apart. **Deleted** (grey) means Youtarr removed the file itself, through a delete in the app or automatic cleanup, or you marked it as deleted; the Videos page hides these by default behind the **Deleted** filter chip, and remembers it when you turn them back on. **Missing** (red) means Youtarr expected a file and could not find it; these stay visible so you can check on them. Hover over or tap either chip, or open the video, for the reason in plain words. When a missing video really is gone, select it and choose **Mark as deleted** (or use the same button in the video's window, from any page), or mark them all from **Settings -> Maintenance & Rescan**, where **Empty trash...** can also forget deleted and missing videos entirely (see [Troubleshooting](TROUBLESHOOTING.md#deleted-vs-missing-videos-and-emptying-the-trash) for what that removes and how it treats the download archive). Both kinds can be re-downloaded with the steps below.

1. **Identify missing videos**
   - Go to "Downloaded Videos" or a specific channel's video page
   - Look for videos marked with a cloud-off icon (missing from disk) or a trash icon (deleted); on the Videos page, turn the **Deleted** filter chip off to see deleted videos
   - The video metadata is still in Youtarr's database, but the file is gone

2. **Select videos to re-download**
   - Check the boxes next to the videos you want to fetch
   - In table view, the header checkbox selects everything currently visible; grid and list views select one video at a time

3. **Choose resolution**
   - Select your preferred resolution for the re-download
   - You can choose a different quality than the original when the download dialog opens

4. **Queue for download**
   - Click **Download** in the selection bar; the dialog turns on **Allow re-downloading previously fetched videos** for you when the selection includes missing or on-disk videos
   - Confirm with **Start Download**; the job will run through the normal downloads queue
   - Original metadata (watch status, etc.) is preserved

## Rescan Files on Disk

Use this when you've moved, renamed, or converted downloaded files outside Youtarr and want Youtarr's database to catch up with what's actually on disk. The rescan walks your downloads folder and updates Youtarr's view of which files exist and where; it does not re-download anything. It also probes files for their actual resolution, so on libraries downloaded before that was tracked, the quality chips on video listings fill in gradually as the scheduled rescan works through them.

Common cases:
- You converted `.mp4` files to `.mkv` (or another supported container) using ffmpeg.
- You restored a backup of your downloads folder to a different location.
- You manually moved files between channel or subfolder directories.

1. **Open Settings -> Maintenance & Rescan**
2. Click **Rescan files on disk**
3. While it runs, the page shows how far it has got: first the folders and video files found while scanning the downloads folder, then how many videos have been checked. Afterwards it shows a summary of the last run: how long it took, how many video files it found on disk for how many videos, what it updated or marked missing, and how many videos are missing now.

You can also start a rescan with **Run now** on the Rescan files on disk card in **Settings -> Scheduling**.

A scan also runs daily on a schedule and once at server startup, so changes you make outside Youtarr will eventually be picked up even if you don't trigger a manual rescan. The scan of the downloads folder and the check of every video always finish, however long a slow share takes. Only the resolution probing is limited (to 5 minutes a run); videos it did not get to are probed on the next run.

If the downloads folder is missing or empty when the scan runs, as it is while a drive or network share is unmounted, the scan does not mark anything missing: it records a run that names the folder and asks whether the drive is mounted, and the Videos page shows the same warning. If only some of its `__subfolders` are empty or unreadable, just the videos stored in those subfolders are left alone; an empty subfolder no video is stored in (for example one a channel was moved out of) does not count. The scan also marks nothing missing in a folder where it finds fewer than half of the downloaded videos stored there (when at least 25 are gone): that usually means the volume mapping points at the wrong folder, not that you deleted most of your library. Videos whose channel folder is still there do not count toward this, so deleting videos in Plex, Jellyfin or Emby, or by hand, does not trigger it: the scan marks them missing as usual. Mount the share (or fix the volume mapping) and run it again. If you really removed the files yourself, **Rescan anyway...** on the Deleted and missing videos card runs the scan without these checks. It says how many videos it would mark missing and asks you to confirm first, and **Mark all missing as deleted** then asks you to confirm that you removed the files yourself before marking them.

**Supported file extensions**: `.mp4`, `.webm`, `.mkv`, `.m4v`, `.avi` for video, plus `.mp3` for audio-only downloads. Youtarr only writes `.mp4` (or `.mp3` for audio-only), but the rescan recognizes any of these so transcoding outside Youtarr won't orphan your library. Files must keep the `[<youtube-id>]` segment in their filename (the 11-character ID in brackets that yt-dlp writes by default) for Youtarr to match them back to the database.

**When to use this vs. Re-download Missing Videos**:
- File is **gone** (deleted): use [Re-download Missing Videos](#re-download-missing-videos).
- File **still exists somewhere** (moved, renamed, or converted): use Rescan.

## Organize Channels with Multi-Library Support

Create separate media server libraries for different content types (e.g., kids content, music videos, educational content).

### Why Use Multi-Library Support?

- **Parental Controls**: Keep kids content separate with different access restrictions
- **Sharing Rules**: Share specific libraries with specific users
- **Better Organization**: Group similar content together
- **Cleaner Interface**: Users only see relevant content in each library

### How to Set Up Multi-Library Organization

1. **Plan your library structure**
   - Decide on subfolder names (convention: use `__` prefix like `__kids`, `__music`)
   - Examples:
     - `__kids` - Child-friendly YouTube channels
     - `__music` - Music videos and concerts
     - `__news` - News and current events
     - `__education` - Educational content
     - `__gaming` - Gaming content

2. **Assign channels to subfolders**
   - Go to the Channels & Playlists page
   - Click on a channel
   - Click the settings icon (gear)
   - Pick or create a subfolder with the **Subfolder** field (use its **Add Subfolder** action for a new name)
   - Save changes

3. **Configure your media server**
   - Create separate libraries in your media server (Plex/Jellyfin/etc.)
   - Point each library to a specific subfolder:
     - Library 1: `/path/to/downloads/__kids`
     - Library 2: `/path/to/downloads/__music`
     - Library 3: `/path/to/downloads` (for channels without a subfolder)
   - A new Videos folder (added with **Add folder** on **Settings -> Library folders**, or with **Add Subfolder**) has no directory on disk until Youtarr saves something into it (its first download, or the downloads of a channel you move into it), so add it to its library after that.

4. **Apply restrictions and sharing**
   - Configure library-specific access controls in your media server
   - Set age ratings and content restrictions per library
   - Share specific libraries with specific users

## Moving Existing Downloads

A channel saves either as regular videos in a Videos folder or as a TV show in a TV shows folder; a channel you add can start as a TV show (**New channels start as**, see [Subscribe to Channels](#subscribe-to-channels)). Setting up TV shows folders and their libraries is covered in the TV Shows section for [Plex](media-servers/plex.md#tv-shows), [Jellyfin](media-servers/jellyfin.md#tv-shows), [Emby](media-servers/emby.md#tv-shows) and [Kodi](media-servers/kodi.md#tv-shows). When a channel that already has downloaded videos switches between the two, or to another TV shows folder, Youtarr moves those videos to where the channel saves now. A change to a TV channel's shows can move downloaded videos too (see [Shows inside a channel](#shows-inside-a-channel)). You review every move before anything moves.

### Switching a channel that has downloads

Open the channel page and click **Edit** (the gear button) in the **Channel Settings** bar, then either:

- open **TV Show** and click **Videos** or **TV show** under **Show this channel as**, or
- on **General**, pick a TV shows folder in **Subfolder** (for a TV channel, another TV shows folder or a Videos folder) and click **Save**. The other settings you changed are saved with the move.

For a channel with downloaded videos, the TV Show section says "This channel has downloaded videos. Switching moves them; you review the move first.", and switching opens the review. A channel with no downloaded videos switches at once ("Switching saves right away.").

Videos that YouTube shows on the channel but a second channel uploaded (an artist's VEVO or Topic channel) belong to the channel and move with it. For ones downloaded before this version, Youtarr goes by the channel's video list in Youtarr and by the channel's folder: if one is left behind, open the channel's page and use **Load More** to list it; the channel's next move then takes it.

**Note:** TV shows are video-only. A channel with an MP3 download type has to change it to Video Only before it can become a TV show. A TV channel moving back to a Videos folder can take an MP3 download type afterwards: save the folder change first, and choose MP3 once the move has finished.

### What the review shows

The review (for example **Move Rick Astley to TV show?**) shows what moves before anything does:

- **To a TV show**: the downloaded videos move to `<TV shows folder>/<show>/` and are renamed as episodes: a season per upload year, numbered by upload time. Files named by the Plex TV Series preset keep the episode number in their file name, a video with no upload time is numbered by download time, and MP3 files move too (TV libraries do not show them).
- **Back to Videos**: the episodes move to `<Videos folder>/<channel>/` and get the file names your current **Video filename template** gives a new download. Their episode numbers are kept for later: switching to TV show again gives them the same numbers.
- **To another TV shows folder**: the show folder moves as it is, and no episode file is renamed.
- Videos saved in other folders today move too. Videos already in place are counted and left alone; a file anywhere in the channel's own folder inside the Videos folder counts as in place, whatever its name.
- **Cannot move**: videos Youtarr will not touch, each with its reason: its file is not where Youtarr recorded it, Youtarr could not find all of its files (its video or its MP3 is gone), Youtarr could not read its folder, another file is already at its new place, Youtarr could not work out its file name, it has no upload or download date to number it by, or its name would leave the downloads folder. They are listed again in the result as not moved yet, with **Retry**, except a video that has no file left. When only its video or its MP3 is gone for good, [rescan files on disk](#rescan-files-on-disk), then use **Retry**. If the move was interrupted, use **Retry** before you rescan: a rescan can make Youtarr take a half-moved video as finished, and its subtitles and other files then stay in the old folder.
- What happens to watch state on each media server (see [Watch state after a move](#watch-state-after-a-move)).
- **Your steps afterwards**: what each connected media server needs for the folder the videos move into.

The button says how many videos move, for example **Move 10 videos**; **Cancel** moves nothing. A review opened by **Save** in Channel Settings saves your other changes when you press the move button, so **Cancel** leaves them unsaved; when you changed the download type away from MP3, they are saved before the review instead, and **Cancel** keeps them. When nothing has to move, the review says "Nothing has to move.", the button is **Switch** and only the setting is saved.

Youtarr does not start a move while something else uses your downloads: downloads in progress or waiting in the queue, the rescan, library repair, automatic video removal, the watch status sync, a yt-dlp update, a media server playlist sync, or another move. It also refuses while the downloads folder looks unavailable, for example a network share that is not mounted. The review says what is in the way, keeps the move button disabled, and checks again every 5 seconds.

### While videos move

- The dialog counts the videos ("Moving 3 of 10 videos..."). You can close it: the move continues, and a banner on every page shows how far it is, with **View** to open it again.
- Downloads wait in the queue until the move finishes, then start on their own.
- Youtarr refuses changes to what is moving, such as deleting one of those videos, or saving or unsubscribing that channel, with "This video is being moved. Try again when that finishes." or "This channel's downloads are being moved. Try again when that finishes."
- Maintenance that reads or writes your downloads (the rescan, library repair, automatic video removal, the watch status sync and yt-dlp updates) is skipped with "Waiting for the move of Rick Astley to finish." (during the main folder move: "Waiting for the move of the main folder to finish."), and media server playlist syncs wait until the move finishes. The Videos page does not mark videos as missing while their files move.
- If Youtarr restarts in the middle, the move continues when Youtarr starts again, as soon as nothing else uses the downloads. If that takes longer than 30 minutes, it stops and offers **Retry**.

### The result

Youtarr moves a video's files together: when one of them cannot move, it puts the others back, and the result lists the video with its reason. Fix the cause and use **Retry**. If a file could not be put back, or the move was interrupted, the video can have files in both places until Retry finishes it. Youtarr never overwrites a file: when the same file is already at the new place, it removes the old copy only after comparing the contents of the two files.

- All moved: "Youtarr moved 10 videos."
- Some did not move: "2 videos not moved yet", each with its title and its reason (for example a permission problem, a folder Youtarr could not read, a file another program has open, not enough free space, or another file already at its new place), and **Retry**.
- None moved, and no earlier try of the move moved any either: "This channel is set to TV show, but its existing videos are still in __Videos. Retry, or switch it back to Videos." A **Retry** that moves none after an earlier try moved some says how many are not moved yet.
- Youtarr asks each connected media server to scan ("Youtarr asked Jellyfin to scan."). If it cannot, the result gives the step to do by hand, for example "go to Dashboard > Libraries, open the library's menu (the three dots) and choose Scan library" on Jellyfin.

**Retry** moves what is left to where the channel's settings say it belongs now. Until then the channel's **TV Show** settings show the count ("2 videos not moved yet.") with **Retry** and **See why**, and in a Youtarr page that was open when the move ended, a banner shows it too, with **View**, until you close it.

**Note:** There is no automatic undo. To go back, switch the channel back: that is a new move, which you review like the first.

### Moving out of the main folder

A TV shows folder cannot sit beside videos saved directly in your downloads folder (the main folder): Jellyfin and Emby leave a library empty when its folder is inside another library's folder. So while channels, playlists, the default folder or downloaded videos still use the main folder, adding a TV shows folder starts by moving what is saved there into a Videos folder. You can also make this move on its own, without a TV shows folder, to get your videos out of the downloads folder itself. You review this move like any other. If you are upgrading, read [Before you add your first TV shows folder](INSTALLATION.md#before-you-add-your-first-tv-shows-folder) first: back up before your first move, because going back to an earlier version afterwards is not supported.

While the main folder is in use, the **Main folder** on **Settings -> Library folders** shows "Videos are saved directly in the downloads folder" with two buttons:

- **Start using TV shows** opens a dialog that lists what happens, in order: Youtarr moves your videos into a Videos folder (you review the move first), Youtarr creates your TV shows folder, you update your media server libraries, and you switch a channel to TV show in Channel Settings -> TV Show. Enter the name in **TV shows folder name** (`TV Shows` unless you change it; it is saved as `__TV Shows` in your downloads folder) and click **Review the move**.
- **Move into a Videos folder** opens the review of the move alone, without a TV shows folder.

Two other places say before you create anything that the move comes first: "Videos are still saved directly in the downloads folder. Adding a TV shows folder starts with moving them into a Videos folder; you review the move first."

- **Add folder** with the **TV shows** type: the button reads **Review the move** instead of creating the folder, and opens the review with the name you typed as the TV shows folder.
- **Channel Settings -> TV Show**, under **Set up a TV shows folder**: **Start using TV shows** takes you to **Settings -> Library folders** with the **Start using TV shows** dialog open.

The review (**Move videos out of the main folder?**) starts with **Videos folder name**, the Videos folder everything moves into. It starts as `Videos`, or `Videos 2` when `__Videos` is a TV shows folder. Type another name to use another folder; once you stop typing, the review is read again for that name. You can name a Videos folder that already exists. A name Youtarr cannot use, for example a TV shows folder's ("__Shows already exists as a TV shows folder. A folder's type cannot be changed."), is explained under the field, and the move button stays disabled. Below the name, the review lists:

- **What moves**: every folder in the main folder with videos Youtarr has on record moves into the Videos folder, keeping its name. When its channel now saves to another Videos folder, its older videos join that folder instead. Videos saved directly in the downloads folder, not in a folder, move into the Videos folder too.
- **The Videos folder**: if it exists, folders are merged into it and nothing is overwritten; otherwise Youtarr creates it.
- **Settings**: channels and playlists that save to the main folder switch to the Videos folder, and if the main folder is your default folder, the Videos folder becomes the default folder.
- **What stays**: folders and files Youtarr has no videos in stay in the main folder, untouched ("These stay in the main folder: ..."). A library on your whole downloads folder keeps showing them until you narrow it, which a move with a TV shows folder asks for.
- Watch state on each media server, and **Your steps afterwards** (see below).

With a TV shows folder, the button reads **Move and add __TV Shows**, with the name you chose. When the move is complete, Youtarr creates the TV shows folder and selects it on **Settings -> Library folders**; the media server steps for it are in the move's result (see below).

**Start using TV shows** or **Add folder**, whichever you opened the review from, closes when the move starts; **Cancel** in the review takes you back to it.

Without a TV shows folder, the button counts the videos, for example **Move 340 videos**, and Youtarr creates no TV shows folder. When no video has to move but channels, playlists or the default folder still name the main folder, the review says "Nothing has to move." and the button reads **Switch to __Videos**: the move only switches those settings to the Videos folder.

While it moves, the dialog and the banner count folders ("Moving folder 3 of 12..."). A completed move that moved something is titled **Videos moved out of the main folder**; one that only switched settings keeps **Move of the main folder**. The result shows:

- All moved: "Youtarr moved 12 folders (340 videos) into __Videos.", and with a TV shows folder "Youtarr created the TV shows folder __TV Shows." A channel saved in another Videos folder gets its own line naming that folder, for example "Youtarr moved 1 folder (2 videos) into __Kids."
- Some folders did not move, with a TV shows folder: "2 folders not moved yet, so __TV Shows was not created. Retry finishes the move.", with the reason for each. Without one, the folders that did not move are listed under "Not moved yet:" after the ones that did (or after "2 folders not moved yet." when none did), with **Retry**. A video whose files are already in the Videos folder under the same name stays where it is ("1 video already has files in __Videos under the same name and was left in place.").
- When the TV shows folder was created but something did not move, it is listed under "Not moved yet:" with **Retry**.
- The scan requests, in one line for every server Youtarr asked ("Youtarr asked Plex, Jellyfin and Emby to scan."); a request that failed keeps a line of its own.

**Retry** moves what is left into the same Videos folder, and creates the TV shows folder only if the move was asked to. After a move that stopped part way (for example by a restart), use **Retry** on that move's result, opened again with **View the last move**: starting the move again from the beginning can be refused with "The downloads folder looks unavailable right now. Nothing can be moved until it is back." until Retry or a rescan has repaired the stored paths.

The main folder's page on **Settings -> Library folders** keeps a **View the last move** link to this result, with its steps and their states as they are now.

#### Your media server libraries after the move

Without a TV shows folder, nothing has to change on your media servers: the review's **Your steps afterwards** says "Nothing to change on your media servers: a library on your whole downloads folder still shows these videos.", and the result lists no step. A library pointed at one channel's folder inside the downloads folder is the exception, with or without a TV shows folder: that folder moves into the Videos folder, so point the library at its new place (for example `/path/to/downloads/__Videos/Rick Astley`).

With a TV shows folder, a library that shows your whole downloads folder has to show your Videos folders instead: Plex would show the new TV shows folder's episodes a second time, and Jellyfin and Emby would leave the new TV library empty. Under **Your steps**, the result says "Two things to do on each media server. Youtarr cannot change your libraries for you." (with one server, it names it). With two or more servers each has a tab, named with its state, for example **Plex - To do** or **Plex - 1 issue**; with one server there are no tabs. Each server has two steps, each marked **To do**, **Done** or **Could not check**, and step 2 also **1 issue** or **2 issues** when its library is there but the check lists a problem with it. A tab reads **To do** when either step is still to do, else the issue count, else **Could not check**, else **Done**; while the check runs it shows the server's name alone:

- **1. Re-point your existing library**: one edit per library that showed your whole downloads folder, with the paths as that server sees them and copy buttons, for example "In Jellyfin: Dashboard > Libraries, YouTube > Manage library. Add these folders, then remove /data/youtube:" followed by every Videos folder, the one the move went into first. A server with no such library reads "Nothing to change: no library on Jellyfin shows your whole downloads folder." and is **Done**.
- **2. Add a TV shows library**: "Checking Jellyfin..." first, then the settings of the TV library to add for the new TV shows folder, from Youtarr's check of that folder. The settings stay in view once the library is found, with the library that shows it ("Already shown by ..."). A library of another type on the folder keeps this step **To do**; a found library with problems lists them. On Plex, the result also shows the library Youtarr sets to refresh after downloads there ("Youtarr set new episodes in __TV Shows to refresh the Plex library YouTube Shows.").

Under a server's steps, **Videos not showing up?** opens that server's menu for scanning by hand, and the server's **Full Jellyfin guide** link opens its guide. Step 2 is checked when the result opens, and after that only by **Check again**, which asks your media servers about both steps ("Asks your media servers whether these steps are done."). The button reads **Checking...** while it works, and "The latest check failed." shows when it could not ask. When a step turns done on a server, Youtarr asks that server to scan. Once every step on every server is **Done**, the result says "All done. Next: switch a channel to TV show in Channel Settings > TV Show."; an issue count or **Could not check** on any server keeps that line away.

The review's **Your steps afterwards** ("Do these after the move finishes.") groups the same two steps by server, without states. The steps for each server are on its page: [Plex](media-servers/plex.md#after-a-main-folder-move), [Jellyfin](media-servers/jellyfin.md#after-a-main-folder-move) and [Emby](media-servers/emby.md#after-a-main-folder-move). Without a connected media server, or when the move could read no server and the check finds none or fails (the result then also offers **Check again**), the result gives the same edit on Youtarr's own paths: "If a library on your media server shows your whole downloads folder, edit it: add the folder ..., then remove ...". A server the move could not read (down when the move started, or connected since) gets that sentence on its own tab, with every Videos folder, and step 1 reads **Could not check**.

### Watch state after a move

A media server can see a moved file as a new, unwatched item. Youtarr restores the watch state its watch status sync has recorded (it syncs first when the last sync is more than 15 minutes old) once each server has scanned the moved files. Keep the sync on in **Settings -> Watch Status**: Youtarr can only restore what it has synced. The review shows, per server, how many of the videos that move are watched or in progress.

- **Plex** keeps watch state when a file moves inside one library, as in the main folder move with one library on your whole downloads folder ("Plex keeps watch state through this move."). A channel switched between Videos and TV show moves into another library, where Plex sees new items: Youtarr restores the Plex owner's watch state, not that of other Plex accounts ("Only the Plex owner's watch state is restored on Plex.").
- **Jellyfin** and **Emby** show every moved file as new, inside one library too. Youtarr restores the played state and resume position it last recorded for each user, also for a user it no longer syncs.

Youtarr tries 1, 5 and 15 minutes after the move and after every watch status sync. It never writes over a state that is at least as watched, or over a watch made after the move. The move's result and the top of **Settings -> Library folders** show how far it is, and update while they stay open (the result of a main folder move only with **Check again** while one of its library edits is still **To do**), for example "Watch state: 2 of 3 restored on Jellyfin; waiting for Jellyfin to scan the new files." If a server still lists the files at their old place with their watch state (a folder mounted where the old one was), the result says so. A video still not restored after 14 days is given up, and Youtarr logs a warning.

Narrowing a library (editing which folders it shows) keeps the watch state of the videos it still shows, on Plex, Jellyfin and Emby.

## Shows inside a channel

Some channels upload real series between their other videos, with titles such as "Hermitcraft 10: Episode 43 - The Big Build" or "BEYBLADE EN Episode 20: ...". A **show** turns the videos whose titles match a pattern into a TV show of its own, numbered the way the titles number them. Every video no show takes stays an episode of the channel's own show.

Shows need the channel to be a TV show: its own folder must be a TV shows folder (see [Moving Existing Downloads](#moving-existing-downloads), and the TV Shows section for [Plex](media-servers/plex.md#tv-shows), [Jellyfin](media-servers/jellyfin.md#tv-shows), [Emby](media-servers/emby.md#tv-shows) or [Kodi](media-servers/kodi.md#tv-shows)). Each show is a show folder in the channel's TV shows folder, next to the channel's own show, so the TV library you already have shows it. The files are laid out as in [Layout For TV Shows Folders](YOUTARR_DOWNLOADS_FOLDER_STRUCTURE.md#layout-for-tv-shows-folders).

### Add a show

Open the channel page, click **Edit** (the gear button) in the **Channel Settings** bar and open **TV Show**. Under **Shows in this channel**, click **Add show**. For a channel saved as Videos the section says "Shows need this channel to be a TV show. Switch it to TV show above first." instead.

The **Add a show** editor has (the info icons beside its headings explain each part):

- **Found in this channel's titles** (a new show only): series found in the titles no show takes yet, each with its number of videos, for example **Final Life (7)**. A series is at least two titles that share the text before an episode number written as `Episode 7`, `Ep. 7`, `Ep 7`, `#7`, `Part 3`, `Pt. 3`, `S2E5` or `Season 2 Episode 5`, also with a `#` after the word (`Episode #7`, `Ep. #7`, `Part #3`). Every title no show takes is read, not only those the **Unmatched** tab lists. Picking one fills in **Show name** and the first pattern, for example `^Final Life: Episode {episode} - {title}`: a starting point you can change. Names that differ only in a number at the end, such as "Hermitcraft 9" and "Hermitcraft 10", are one series with that number as its season (`^Hermitcraft {season}: Episode {episode} - {title}`). A series named after each episode's own title is found too, from the name after the last " - " (or another dash with spaces around it), " | " or ": " before the episode number: "Chimpy's Revenge - Blark and Son (Season 2, Ep. 8)" and its siblings give **Blark and Son** with `^{title} - Blark and Son (Season {season}, Ep. {episode})`. A title with no episode number is never suggested. Titles another show takes, and a series with the name of one of the channel's shows, are not offered. The series go away once you edit the name or the pattern yourself. When the channel has more than 20,000 titles no show takes, only the first 20,000 are read and the counts are lower bounds, for example **Final Life (7+)**.
- **Show name** and **Folder name**. Left empty, a new show's folder is the channel's name, then the show's name (the field reads "The channel's name, then the show's name" until the preview gives the folder, and "Starts with the channel's name, so shows of two channels never share a folder."), for example `Grian - Hermitcraft` for the show Hermitcraft on the channel Grian. A show whose name already starts with the channel's name as a whole word keeps its name alone (`Grian - Builds`), unless its name is just the channel's (`Grian - Grian`), and a long channel name is shortened to keep the folder name within 80 bytes. A typed folder name is used as typed, with characters a folder can't hold replaced. An existing show keeps its folder: clearing the field does not rename it. There is no folder to pick: the line under the folder name says where the episodes go, for example "Episodes are saved in __TV Shows/Grian - Hermitcraft/." Two shows can't use one folder name in a TV shows folder. When the name is taken, Youtarr offers another one (`Use "Hermitcraft (Grian)"`, or the channel's id in place of its name when the show's name starts with the channel's name or that one is taken too), or **Restore the removed show** when a removed show of this channel used it.
- **Title patterns**: one or more patterns, tried in order (see [Title patterns](#title-patterns)), each with its **Season** and **Episode** (see [Season and episode numbers](#season-and-episode-numbers)). **Insert:** `{episode}`, `{season}` and `{title}` put that placeholder at the cursor of the pattern you were last in. Under each pattern a line says what it does with the channel's known titles, for example "7 titles become episodes. "Final Life: Episode 1 - Spawn" is S01E01, named "Spawn"." or "No title becomes an episode through this pattern yet."; it is dimmed while the preview of your latest change is on its way.
- **Add another pattern**: for a series whose titles are written in more than one way. Each pattern has its own **Season** and **Episode**, and they are tried in order. To add another show, save this one first. A show keeps at least one pattern, so a single pattern has no remove button.
- **More options**, folded for a new show and open when the show has exclude terms, season names or a poster choice other than the first episode's thumbnail:
  - **Exclude titles containing**: one term per line. A title containing any of them never joins this show (another show can still take it), for example `Official Trailer`.
  - **Season names**: **Name a season** adds a **Season** (0 to 199, or an upload year from 1928 to 2500) and its **Name**, so your media server shows "V-Force" instead of "Season 2". Plex needs a setting for this, and for a show Plex already lists, **Refresh Metadata**; see [On your media server](#on-your-media-server). With Plex connected, the info icon beside **Season names** says so too.
  - **Poster**: **Poster from** picks what the show's poster is made from: **The first episode's thumbnail** (the default), **An episode's thumbnail** (pick it under **Episode**; "No episode yet." while the preview lists none), or **The channel's picture** (see [The show's poster](#the-shows-poster)).
- **Preview**: what the show would do, updated as you type (see [The preview](#the-preview)).

**Save show** saves the show. While it can't, the reason is beside it: "Name the show.", "Write a pattern." or "Fix the season names." For a new show, **Save and add another** saves it and empties the editor for the next one, for a channel with several series.

When several shows match a title, the first show in the list takes the video. The arrow buttons beside each show change the order.

### Title patterns

A pattern describes the titles of the series, in a simple syntax:

- Text matches ignoring case, and a space matches any spaces.
- `*` matches any text.
- A pattern matches anywhere in the title, unless it starts with `^`, which matches from the start of the title.
- Placeholders take parts of the title: `{season}` and `{episode}` a number, `{title}` the episode title. `{episode_end}` and `{part}` are recognized but not placed yet.

For example, `Hermitcraft {season}: Episode {episode} - {title}` reads "Hermitcraft 10: Episode 43 - The Big Build" as season 10, episode 43, "The Big Build". A new pattern starts with its **Season** at **Fixed season** 1; writing `{season}` into it sets **Season** to **From the title ({season})** for you (see [Season and episode numbers](#season-and-episode-numbers)).

A good pattern starts with `^` and the series name and ends with `{title}`, for example `^Name: Episode {episode} - {title}`. The `^` takes only titles that start that way, not every title that mentions the series, and `{title}` gives each episode its own name in its file name (`S01E07 - The Raid [id].mp4`) instead of the whole video title. When the episode's title comes first and the series name after it, start with `{title}`: `^{title} - Blark and Son (Season {season}, Ep. {episode})`.

**Edit as regular expression** shows the pattern as a Python regular expression with the named groups `season`, `episode` and `title` (and `episode_end` and `part`). The button works once the preview has read the pattern, so name the show and write a simple pattern first. **Use the simple syntax** brings back the simple pattern you had: changes made to the expression are not carried back, and a pattern saved as a regular expression has no simple form to go back to. In a regular expression, **Insert:** puts the named group instead of the placeholder, for example `(?P<episode>[0-9]+)`.

A regular expression is case-sensitive unless it starts with `(?i)` (one switched from a simple pattern does). Channel downloads use the same expression with its groups unnamed, so saving refuses:

- backreferences, such as `(?P=episode)` or `\1`, and conditional groups, such as `(?(1)...)`
- flags such as `(?i)` anywhere but at the start
- a group name other than those five, or one used twice
- an expression Python can't compile, or one that takes too long to check ("A title pattern took too long to check (over 15 seconds). Simplify the pattern.")

A pattern can be 500 characters long. Neither a pattern nor an exclude term can contain a line break or another control character (a tab is fine).

### Season and episode numbers

Each pattern says where its numbers come from:

- **Season**: **From the title ({season})**, a **Fixed season** with its **Season number** (0 to 199; season 0 is saved as `Season 00`), or the **Upload year**.
- **Episode**: **From the title ({episode})**; **Next number in the season**, where each new episode gets the next number, oldest upload first, and a number once given is never given again, even when its video leaves the show; or **Upload time (year seasons)**, numbered like the channel's own show by the upload's month, day, hour and minute (UTC). Upload time works only with the **Upload year** season.

A season from the title needs `{season}` in the pattern, and an episode from the title needs `{episode}`. Writing `{season}` into a pattern whose **Season** is still the starting **Fixed season** 1 sets it to **From the title ({season})** for you. If you set **Season** to a **Fixed season** yourself, the number `{season}` reads from the title is ignored and every matching video gets that one season. A season read from a title can be at most 199; a larger one, or a title missing a number the pattern needs, is listed as not supported.

Upload-year seasons and upload-time episodes come from a video's exact upload time, which Youtarr knows once the video is downloaded. A video not downloaded yet waits for its number, marked "Numbered when it downloads".

An episode's file is named with its code, then the episode title from `{title}` (else the whole video title), for example `Season 10/S10E43 - The Big Build [id].mp4`.

### The preview

Under **Preview** the editor shows what the show would do with the channel's videos Youtarr knows ("Based on 120 known videos. To check more of the channel's videos, use Load More on its page."):

Each tab starts with one line saying what it lists:

- **Episodes**: "Videos this show takes, with the number each one gets." Each says whether it is **Downloaded**, **Queued** or **Not downloaded**.
- **Duplicates**: "Videos that claim a number another video already holds." (see [Duplicates](#duplicates)).
- **Gaps**: "Episode numbers missing between the ones found.", per season, for example "Season 10: 41 of 43; missing E7, E12". Seasons numbered by upload year or upload time have none.
- **Unmatched**: "Videos no show takes. They stay episodes of the channel's own show."
- **Not supported**: "Videos a pattern matches but Youtarr cannot place, such as compilations and parts.": compilations ("Compilation of episodes 19-20: not supported yet"), parts ("Part 2 of episode 1: not supported yet"), and titles without a number the pattern needs or with one out of range. These videos stay in the channel's own show.
- **Would change**: "Videos that get a different show or number when you save.", each as "from -> to".

A downloaded video whose file is outside the downloads folder joins its show, but its file stays where it is.

### Saving a change

- A change that touches only videos you haven't downloaded saves at once. So does a new show name or season name: Youtarr rewrites the show's NFO files, and no file moves.
- A change that moves downloaded videos (into a show, to another episode number or show folder, or back to the channel's own show) is reviewed first. The preview says so ("3 downloaded videos move when you save: you review the move first."), and **Save show** opens the review. Nothing is saved until you confirm the review.
- The review, for example **Move Grian's videos to match its shows?**, lists per show what moves ("4 downloaded videos move into Hermitcraft (__TV Shows/Grian - Hermitcraft/) and are renamed as its episodes.", "2 downloaded episodes of Hermitcraft go back to Grian's own show, numbered by upload time."), the watch state on each media server and your steps afterwards, as for a channel switch (see [What the review shows](#what-the-review-shows)). The button says how many videos move, for example **Move 4 videos**, or **Save the shows** when none can move.
- The move runs like a channel switch (see [While videos move](#while-videos-move)). The result reads "Youtarr moved 4 videos.", "The shows are saved. No video moved." when nothing had to move, or, when none could move, "The shows are saved, but 2 videos are still where they were. Retry to move them." Videos that did not move are listed with their reasons and **Retry**, and the channel's **TV Show** settings show the count until they have moved.

**Note:** There is no automatic undo. To go back, change the shows back: that is another change, reviewed the same way.

### Remove and restore a show

The remove button (trash icon) beside a show asks first: "Remove Hermitcraft? Its downloaded episodes go back to Grian's own show. If you restore it later, episodes numbered from their titles get the same numbers again; numbers you assigned by hand, and "next number" episodes, are numbered anew." When the show has downloaded episodes, removing it opens the move review. A removed show is listed under **Removed shows** with **Restore**, and its folder name stays reserved for it. A restored show returns to its old place in the list.

### Duplicates

When two uploads claim the same episode (a re-upload, a remaster), one video gets the number: the one that already holds it, while its title still claims it and it is downloaded or still on YouTube (not members-only); otherwise the earliest upload, where uploads removed from YouTube or members-only come after all the others. That is how saving the shows decides. A download decides once more: the copy you download takes the number when the video holding it is not downloaded and got the number from its title (not one you assigned, and not a next-number, upload-time or upload-year number); the video that held it becomes the duplicate. The others are duplicates, listed under **Duplicates and errors**:

- A copy you haven't downloaded is ignored, so automatic downloads and Download All skip it ("Ignored, so it isn't downloaded.", or "You ignored it." when you had ignored it yourself). If it stops being a duplicate, Youtarr takes back only the ignore it set.
- A copy you already downloaded is never ignored or deleted. When the video holding the number is downloaded too, or holds it another way, the copy is kept as an episode of the channel's own show ("Downloaded duplicate: kept as an episode of Grian's own show."). An episode you already have never loses its number to a download. A move review that sends a video there says so ("1 downloaded video holds an episode number another video already has. It goes to Grian's own show and is listed as a duplicate.").
- A copy you downloaded and then deleted, or whose file is missing, stays listed. It reads "This copy is no longer downloaded.", unless Youtarr has ignored it ("Ignored, so it isn't downloaded.").

Each duplicate offers **Use this copy instead** (it takes the episode number; the video that held it usually becomes the duplicate), **Not a duplicate** (opens **Change episode** to give it a number of its own), and, for a downloaded copy, **Delete this copy**. When a title claims an episode it isn't (a mislabeled upload), **Not a duplicate** gives that video a number of its own.

A video whose title could not be checked against the shows reads "Its title could not be checked against the shows. Check again; if it keeps failing, see Youtarr's log." with **Check again**. Until a check succeeds, the video is saved in the channel's own show.

### Change one video's episode

On the page of a TV channel with shows, click a video's thumbnail to open its details. The **Episode** line says where the video is now (for example "S10E43 of Hermitcraft", "Not in a show" or "Hermitcraft, numbered when it downloads"), and **Change episode...** opens **Change episode**:

- Pick a **Show**, **Season** and **Episode**, and click **Assign**. "A number you assign stays until you change it: new titles and show edits never move it." A video that held that number loses it.
- **Not an episode** takes a video that is in one of the shows out of them for good, even after pattern edits; it stays in the channel's own show.
- **Back to automatic** undoes either.

When the video is downloaded and has to move, the move review opens first.

### Only download videos that belong to a show

With **Only download videos that belong to a show** on, "Channel downloads skip videos no show takes. Download All queues only show episodes." Channel downloads go by the title, through each show's patterns and exclude terms, so a video you assigned to a show by hand whose title no pattern matches is downloaded by Download All or by selecting it, not by channel downloads. The switch can be turned on only while the channel has a show, and does nothing while the channel is saved as Videos.

### On the channel page

- A **1 show** or **2 shows** chip in the channel's header and on the Channels & Playlists page.
- Under **Filters** above the video list, a **Show** filter: **All videos**, or one show's episodes. With a show chosen, **Missing episodes** lists per season the episodes not downloaded yet and the numbers no known video holds ("No known video for E7, E12.").
- A video not downloaded yet that already has its number in a show carries a chip with that code (its tooltip reads, for example, "Planned TV episode: Hermitcraft, S10E44, once downloaded").
- On **Settings -> Library folders**, the channel's entry in a TV shows folder counts its shows, for example "Grian 12 episodes - 2 shows".

### New downloads and the download dialog

A download of the channel's video is checked against its shows when it finishes: a video a show takes lands in that show, any other in the channel's own show. A refresh of the channel's video list checks the videos it newly finds; videos Youtarr already knew keep their episode, even when their title changes on YouTube, until you next save the shows.

A video already saved in the channel's own show stays there when it is downloaded again, even if a show's pattern matches it now. Saving the shows moves it.

A video Youtarr downloaded for another channel, such as a collaboration both channels list, stays that channel's: it never becomes an episode of this channel's shows.

When you pick a folder in **Override Destination** in the download dialog for one of the channel's videos, the video is saved as a regular video in that folder, also when it belongs to a show. The dialog warns: "Saves as a regular video in __Videos, not as an episode. It will not appear in Grian or its shows on your media server until this channel's videos are next moved." The channel's next move (a show change or a switch) takes it to its show.

### Switching the channel to Videos and back

A TV channel with shows switches to Videos like any other (see [Switching a channel that has downloads](#switching-a-channel-that-has-downloads)). The review adds a line such as "6 of them are episodes of this channel's shows (Hermitcraft). They become regular videos too. The shows and their episode numbers are kept for when the channel is a TV show again."

While the channel is saved as Videos, its shows rest: **TV Show** lists them and says "This channel's shows rest while it is saved as Videos. They and their episode numbers are kept, and apply again when you switch it back to TV show." Resting shows take no video, change no download, and number nothing. Copies that Youtarr ignored as duplicates while the channel was a TV show stay ignored while the shows rest; to download one, unignore it on the channel page (**Unignore** in the table view, or the thumbnail's ignore button, "Click to unignore"; see [Ignore Videos from Auto-Downloads](#ignore-videos-from-auto-downloads)).

When you switch the channel back to TV show, Youtarr checks the channel's titles against the shows again, so videos listed or downloaded in the meantime join their shows. When downloaded videos move, the review says, for example, "8 downloaded videos go into this channel's shows (Hermitcraft). Episodes that already had a number keep it."

A TV channel moved to another TV shows folder takes its shows along: each show folder keeps its name there (unless another show already uses it), and no episode file is renamed.

### The show's poster

While **Channel poster.jpg** is on (Settings -> Core -> **Media server files**), each show inside a channel gets a `poster.jpg` of its own in its show folder, made from an episode's thumbnail: the thumbnail in the middle of a blurred, darker copy of itself. The channel's own show keeps the channel's picture. The editor's info icon beside **Poster** says: "The picture your media server shows for this show. Youtarr builds it from an episode's thumbnail, which it gets from YouTube when that episode is not downloaded. A poster.jpg you put in the show's folder yourself is never replaced. Your media server may keep the old poster until you refresh the show there."

- **The first episode's thumbnail** is the first episode Youtarr knows of, downloaded or not: the lowest season from season 1 up (season 0 only when no other season has an episode), then the lowest episode; an episode waiting for its number comes last.
- **An episode's thumbnail** uses the episode you pick.
- **The channel's picture** uses the channel's picture, as the channel's own show does. A show with no known episode has it too.

Youtarr takes the thumbnail from beside the episode's file, else from its own image cache, else from YouTube. When it can't get the thumbnail, the poster is made from the next downloaded episode with a thumbnail, else from the channel's picture, and Youtarr tries that episode's thumbnail again later. The poster is checked after a download into the show, when you save the channel's shows, and when a move writes the show's folder.

A `poster.jpg` that Youtarr did not write, or one it wrote that you have since edited, is never replaced. But when a show's folder is emptied (the channel goes back to Videos, the show is removed, its last episode is deleted, or the channel moves to another TV shows folder), Youtarr removes the folder with its artwork, a poster of your own included, so keep a copy of it elsewhere. Delete `poster.jpg` and Youtarr writes a new one at the next of those moments; your media server may keep showing the old one until you refresh the show there.

### On your media server

Shows are TV shows in the TV shows folder your library already covers, so they appear without a new library. On Plex, season names need **Use season titles**, and for a show Plex already listed, **Refresh Metadata** (see [Plex: Season names](media-servers/plex.md#season-names)). Jellyfin and Emby show them with the library settings Youtarr's setup steps give (see [Jellyfin](media-servers/jellyfin.md#season-names) and [Emby](media-servers/emby.md#season-names)).

## Browse and Filter Channel Videos

Explore all videos available from your subscribed channels, even if you haven't downloaded them yet. This feature uses yt-dlp to fetch channel information directly from YouTube - no API key required.

### Using the Channel Video Browser

**Note:** *By default Youtarr only fetches the most recent 50 videos data per tab. To fetch ALL video data, click the `Refresh All` button.*

1. **Navigate to a channel**
   - Go to the Channels & Playlists page
   - Click on any subscribed channel

2. **Browse by content type**
   - Use the tabs to filter:
     - **Videos**: Long-form content
     - **Shorts**: Short-form vertical videos
     - **Streams**: Live streams and premieres

3. **Use filtering and view controls**
   - **Search**: Filter by title or keywords
   - **Hide downloaded**: Toggle this option to focus on videos that still need to be fetched
   - **View mode**: Switch between table/grid/list layouts; table view exposes sortable columns
   - **Sorting**: In table view click the column headers to sort by publish date, title, duration, or file size

4. **Live status indicators**
   - Videos currently streaming show a **LIVE** indicator
   - Youtarr won't download live streams until they finish

5. **Download from the browser**
   - Select specific videos you want to download
   - Click "Download" in the selection bar
   - Choose quality and start the download

6. **Publish date accuracy note**
   - YouTube's API doesn't provide exact publish times for older videos
   - Recent videos have accurate timestamps

### Ignore Videos from Auto-Downloads

Mark specific videos to exclude them from automatic channel downloads.

1. **Find the video** you want to ignore
   - Browse the channel's video list

2. **Click the ignore button**
   - For videos not yet downloaded, click the "ignore" icon
   - Video will be skipped during automatic channel refreshes

3. **Bulk ignore**
   - Select multiple videos
   - Click "Ignore" in the selection bar

4. **View ignored videos**
   - Ignored videos are tracked in `config/complete.list`
   - They won't appear in download recommendations
   - You can still manually download them if you change your mind

## Find Videos on YouTube

Search YouTube from inside Youtarr and see which results you already have, which are missing, and which are new.

1. **Open Find Videos on YouTube**
   - In the sidebar, expand **Videos** and click **Find Videos on YouTube**
   - Enter a search query (up to 200 characters)
   - Pick a result count (10, 25, 50, or 100), optionally choose a minimum duration (**1+ min** hides Shorts), and click Search
   - The query is kept in the page address, so the browser's Back button returns you to the same results without searching again

2. **Results**
   - Listed in YouTube's own relevance order by default. Sort by published date, views, duration, title, or channel from the table's column headers on desktop (click a header again to reverse it, a third time to return to relevance) or from the **Sort** menu on phones and in grid view
   - Desktop opens results in a table; the toggle beside the Search button switches to a grid of cards. The choice, the sort, and the minimum duration are remembered
   - Each result shows the channel, duration, how long ago it was published (the exact date on hover), and the view count; videos of a minute or less carry a **Short** badge
   - Live and upcoming streams are left out, since a download would record the stream
   - If a minimum duration is selected, shorter results are hidden in the browser and the page shows how many results were filtered out
   - A status chip appears only when there is something to know:
     - **Downloaded**: already in your library
     - **Deleted**: previously downloaded and removed by Youtarr
     - **Missing**: previously downloaded but gone from disk
     - **Queued** / **Downloading**: on its way
   - Channel names link to the channel page for channels you follow (marked **Subscribed**); other channel names offer to add the channel
   - The download icon on a row queues that one video; tick several and use the selection bar to download them together
   - Click a result to open the video detail modal, where you can download, play (if downloaded), or open it on YouTube

3. **Notes**
   - Rate-limited to 10 searches per minute per session; server-side timeout is 60 seconds
   - Nothing is persisted from the search itself, only videos you download get saved

## Preview and Play Videos

Click any thumbnail on the Videos page or a channel page to open a video detail modal with extended metadata and in-browser playback.

1. **Open the modal**
   - Click the thumbnail of any video in the Videos page, a channel's video list, or the channel page's grid/list/table views
   - On mobile, the modal opens fullscreen with a back arrow; on desktop it opens as a centered dialog

2. **Extended metadata**
   - Description, tags, view count, likes, resolution, fps, file sizes, and related file paths
   - For downloaded videos, the modal shows the downloaded format's dimensions from the video metadata, with the quality tier alongside when it isn't obvious from the numbers (e.g. `608x1080 (1080p)` for a vertical video); video listings show a small tier chip based on the file's measured on-disk resolution
   - For downloaded videos, data is served from the cached `.info.json`
   - For videos not yet downloaded, Youtarr fetches metadata on demand via yt-dlp (this can take a few seconds on the first open)
   - Metadata fetched this way is cached in `jobs/info` for three weeks after it was fetched, then removed by the nightly file rescan; a downloaded video's metadata stays until you empty the trash

3. **In-browser playback**
   - Downloaded videos stream directly from Youtarr through the built-in player; no media server required
   - Playback is authenticated via your existing session

4. **Actions from the modal**
   - Download, protect, delete, ignore, and rate actions are all available inside the modal
   - Changes sync back to the source page when the modal closes

## Track Watch Status from Media Servers

If you've connected Plex, Jellyfin, or Emby, Youtarr can pull watch status from them: which videos have been played, how far through, and when. Youtarr only reads from your servers, except to restore watch state after it moves your downloads (see [Watch state after a move](#watch-state-after-a-move)).

### How it works

- On a schedule (every 4 hours by default) Youtarr asks each connected server who has watched what and stores the results.
- Only videos a server actually reports on get recorded. A video with no watch data means "never synced" or "unknown", not "unwatched".
- By default Youtarr syncs every user account on the server, not just yours. Jellyfin and Emby report full detail (played, percent watched, last watched) for every user. Plex reports full detail for the server owner; other Plex accounts come from the server's play history, which only records completed plays, so those users show as watched or not with no in-progress positions.
- Videos Youtarr marks as missing still sync. If a file was moved somewhere Youtarr can't see but a media server still has it, its watch status keeps updating; files are recognized by the `[video-id]` at the end of the filename, so this works even if the file was renamed.
- Watching a video in Youtarr's built-in player doesn't mark it watched. Watch status only comes from your media servers.

### Settings

Open **Settings -> Watch Status** to:

- Turn the sync on or off and change how often it runs
- Run a manual **Sync Now** and see per-server results for the last run
- Toggle whether all users are synced, per server (on by default)
- Choose when a video counts as "Watched" in listings: when **any** synced user has watched it (the default), or only when the primary account (the Plex owner or your configured Jellyfin/Emby user) has

### Where it shows up

- A **Watched** chip appears on videos in the Videos page, channel pages, and playlist pages. Hover it to see which servers reported the watch.
- The video detail modal lists per-user detail: who watched it, on which server, how far through, and when.
- On the Videos page and channel pages, the **Watched** filter chip cycles through three states: off, show only watched, or hide watched.
- On a playlist page, use the **Watched** dropdown (All / Watched / Not watched) next to the **Show** control.

When you filter for unwatched videos, the results include videos that have never been synced. Youtarr can't tell "not watched" apart from "no data yet", so it errs on the side of showing them.

### What determines if a video is "watched"

Youtarr doesn't decide this; it shows whatever your media servers report. All three servers mark a video played once playback passes a percentage threshold (90% by default), and each one lets you change it:

- **Plex**: Settings -> Library -> **Video Played Threshold**
- **Emby**: Emby Server -> Library, edit the library, then **Max resume percentage** at the bottom of the dialog (this one is per-library)
- **Jellyfin**: Server -> Playback -> Resume -> **Maximum resume percentage**

On Emby and Jellyfin the same setting also controls resume: stop after the threshold and the title counts as fully played instead of resumable. If you finished a video and it isn't showing as watched in Youtarr, check this setting on the server you played it on, then run a sync.

## Common tasks

- Set a per-download override: When downloading manually, use the download/settings dialog to pick a rating or clear it (NR) for that specific download.
- Configure a channel default: Open a channel, click the settings (gear) and set `Default Rating` to apply to that channel's future downloads.
- Upgrading from an older Youtarr version: If you upgraded and want ratings populated for existing videos, run the backfill script described below.

### Backfilling ratings for existing videos

The `backfill-ratings.js` script finds all videos with no `normalized_rating` and fetches ratings from YouTube via yt-dlp.

> **Warning — this can take a very long time for large libraries.** Each video requires a yt-dlp metadata fetch (~5 seconds per video). For example: 1,000 videos ≈ 1.5 hours; 10,000 videos ≈ 14+ hours. Run `--dry-run` first to see how many videos need backfilling, then plan accordingly (e.g., run overnight, use `screen`/`tmux`).

The script must run inside the Docker container, but the Youtarr image does not include the `scripts/` folder. Copy the script in first, from your Youtarr checkout (without a git checkout, download [`scripts/backfill-ratings.js`](https://github.com/DialmasterOrg/Youtarr/blob/main/scripts/backfill-ratings.js) from GitHub and adjust the source path):

```bash
# 1. Copy the script into the running container
docker exec -u 0 youtarr mkdir -p /app/scripts
docker cp scripts/backfill-ratings.js youtarr:/app/scripts/backfill-ratings.js
# Let the container's user write the log file next to the script
docker exec -u 0 youtarr chown -R "$(docker exec youtarr id -u):$(docker exec youtarr id -g)" /app/scripts

# 2. Preview what would change (no database writes) - run this first!
docker exec youtarr node scripts/backfill-ratings.js --dry-run

# 3. Run for real (consider using screen/tmux for large libraries)
docker exec -it youtarr node scripts/backfill-ratings.js
```

The copied script lives only in the current container. Recreating the container (for example when updating Youtarr) removes it, so copy it in again if you need to re-run it.

**`--dry-run` flag** — Previews changes without modifying the database and shows how many videos need backfilling. Always run this first.

**Log file** — A timestamped log is written to `scripts/backfill-ratings-<timestamp>.log` inside the container.

**Behavior notes:**
- Processes in batches of 10 with 500 ms rate limiting between requests
- Videos that fail metadata fetch are marked `backfill-failed`
- Videos with no rating data available are marked `backfill-no-rating`
- Safe to re-run — already-rated videos are skipped, so if interrupted you can just run it again

## Content Ratings

Youtarr now supports content ratings for videos and channels. Ratings are normalized to common media-server values (for example `G`, `PG`, `PG-13`, `R`, `NC-17`, and `TV-*`) and surfaced in the UI as badges and in the video metadata. They can also be used to drive automated policies or filter downloads.

How ratings are determined (priority):

1. Manual Override — a rating explicitly set when performing a manual download (or via the download dialog override). This takes highest priority.
2. Channel Default — a `default_rating` can be configured on a channel and applies to unrated videos for that channel.
3. Mapped Metadata — ratings parsed and normalized from yt-dlp/YouTube metadata (MPAA, TV-PG, YT age-restrictions, or `age_limit` heuristics).
4. NR / Not Rated — no rating could be determined; treated as unrated/null.

### Max Rating filter

The Videos and Channel pages have a **Max Rating** filter that hides videos rated above the rating you pick. Film and TV ratings share one scale: G, TV-Y, and TV-G; then PG, TV-PG, and TV-Y7; then PG-13 and TV-14; then R and TV-MA; then NC-17. For example, a maximum of R keeps TV-MA videos but hides NC-17 ones.

Unrated videos are always shown, since most YouTube videos carry no rating. On a Channel page, a video that hasn't been downloaded is judged by the channel's default rating (the rating shown on its badge), so setting a channel default also controls how the filter treats that channel's undownloaded videos.

## External Access with API Keys
Send videos to Youtarr from anywhere using API keys. This enables one-click downloads from browser bookmarklets, mobile shortcuts, and automation tools. A separate read-only key lets a dashboard such as Homarr or LobsterBoard show your library and download status; see [Dashboards](API_INTEGRATION.md#dashboards).

> **Note**: API keys currently support **single video downloads only**. Playlists and channels require the web UI.

### Create an API Key

1. **Open Settings -> API Keys & Bookmarklet**
   - Click "Settings" in the navigation menu, then open the **API Keys & Bookmarklet** page

2. **Create a new key**
   - Click "Create Key"
   - Enter a descriptive name (e.g., "iPhone Shortcut", "Work Laptop")
   - For a dashboard, tick **Read-only status key**. That key reads your library and download status and cannot start downloads
   - Click "Create"

3. **Save the key immediately**
   - The full key is shown only once
   - Copy it to a secure location before closing the dialog

### Versioned external API keys and the Requests page

When the server runs with `EXTERNAL_API_ENABLED=true` (see [External API](EXTERNAL_API.md)), the same settings page gains an **External access keys** section below the bookmarklet keys. These keys use `/external-api/v1` for approved catalog access and approval-backed video, channel, and deletion requests. Bookmarklet keys cannot use `/external-api/v1`, and external keys cannot use the bookmarklet endpoint. With the variable unset, the Requests page is hidden and the section appears only while an external key is still active, so you can revoke it (it still counts toward the 20-key limit); you cannot create, edit or regenerate external keys until the API is turned back on.

1. Click **Create external key**, name it, choose its permissions and content policy, and select the channels it may see.
2. To change grants later, use the edit action on the key's card. Youtarr asks for confirmation before saving a change that widens what the key can see or request.

Open **Requests** in the main navigation to review what external clients submitted. The page filters by status, requester, and type, and every approval or rejection is confirmed first. The **Show Requests in navigation** switch on the API keys page hides the link without turning the API off; the page stays reachable at `/requests`.

- **Approve** rechecks the requester's current role and policy, its current
  channel grant, the enabled cached catalog entry, media type, rating, and
  downloaded/duplicate state, then hands the work to a background runner. The
  request shows **Approved** until the work starts, then **Processing**, then
  **Completed** or **Failed**; the page refreshes itself while any request on
  it is approved or processing. A request held while downloads are paused
  stays Approved with a note saying what it is waiting for.
- **Reject** requires a short reason. Rejection is final for that request, but
  clears the active dedupe record so the client can submit a new request later.
- Requests that are no longer safe fail without exposing internal errors.
  Temporary work-capacity or storage limits hold the request as Approved for
  automatic retry.
- Channel approval provisions the canonical channel and grants it to the
  requester by default. Video deletion approval removes only the downloaded
  asset; it never removes the channel subscription.

The Requests page uses your Youtarr login (or no login when `AUTH_ENABLED=false`). External API keys cannot reach the review queue or its actions.

### Install a Browser Bookmarklet

After creating an API key, you can set up a bookmarklet to send videos with one click:

1. **Get the bookmarklet**
   - In the key creation dialog, drag the "📥 Send to Youtarr" button to your bookmarks bar
   - Or copy the bookmarklet code and create a bookmark manually
   - The button is only shown in that dialog. If you close it before saving the button, create another key to get a new one

2. **Use the bookmarklet**
   - Navigate to any YouTube video page
   - Click the bookmarklet in your bookmarks bar
   - An alert confirms the video was queued

### Set Up Mobile Shortcuts

**Apple Shortcuts (iOS/macOS)**:
1. Create a new Shortcut
2. Add "Get URLs from Input" for Share Sheet integration
3. Add "Get Contents of URL" with your Youtarr server URL and API key
4. Enable "Show in Share Sheet" for YouTube

**Android (Tasker/Automate)**:
1. Create an HTTP Request action
2. Configure POST to your Youtarr download endpoint
3. Include your API key in the headers

For detailed setup instructions and code examples, see the [API Integration Guide](API_INTEGRATION.md).

### Manage Your API Keys

- **View keys**: Settings -> API Keys & Bookmarklet shows all your keys
- **Monitor usage**: Check "Last Used" and "Uses" columns to track activity
- **Delete keys**: Click the trash icon to revoke a key instantly
- **Rate limiting**: Adjust requests per minute to prevent abuse

## Next Steps

Now that you know how to use Youtarr's features, check out these guides for advanced topics:

- [Configuration Reference](CONFIG.md) - Detailed explanation of all settings
- [API Integration Guide](API_INTEGRATION.md) - Bookmarklets, mobile shortcuts, dashboards, and automation
- [Media Server Setup](MEDIA_SERVERS.md) - Configure Plex, Kodi, Jellyfin, or Emby
- [Media Server Playlists](MEDIA_SERVER_PLAYLISTS.md) - Sync subscribed playlists to Plex, Jellyfin, and Emby
- [Troubleshooting Guide](TROUBLESHOOTING.md) - Solutions to common issues
- [Database Management](DATABASE.md) - Advanced database operations

## Getting Help

- [Troubleshooting Guide](TROUBLESHOOTING.md) - Common issues and solutions
- [GitHub Issues](https://github.com/DialmasterOrg/Youtarr/issues) - Report bugs or request features
- [Discord Server](https://discord.gg/68rvWnYMtD) - Join the community for help and discussion
