# Plex Integration Guide

Complete guide for integrating Youtarr with Plex Media Server.

## Table of Contents
- [Overview](#overview)
- [Library Setup](#library-setup)
- [TV Shows](#tv-shows)
- [Youtarr Settings](#youtarr-settings)
- [Native Playlist Sync](#native-playlist-sync)
- [Watch Status Sync](#watch-status-sync)
- [Multi-Library Organization](#multi-library-organization)
- [What You'll See](#what-youll-see)
- [Tips and Best Practices](#tips-and-best-practices)
- [Troubleshooting](#troubleshooting)

## Overview

Youtarr provides full Plex integration with:
- Automatic library refresh after downloads
- Embedded MP4 metadata for rich display
- Channel poster artwork
- OAuth authentication for API token retrieval
- Multi-library support through subfolders
- Native playlist sync: subscribed YouTube playlists appear as Plex playlists (see [Native Playlist Sync](#native-playlist-sync))
- Watch status sync: Youtarr pulls who has watched what from Plex (see [Watch Status Sync](#watch-status-sync))

## Library Setup

Each `__name` download folder is either a **Videos folder** or a **TV shows folder**, and Plex needs a library of the matching kind for it:

- **Videos folder** (the default): give it an "Other Videos" library. This is the standard method, in place since Youtarr's inception, extensively tested, and it works out of the box.
- **TV shows folder**: give it a "TV Shows" library. Youtarr saves each channel there as a TV show, with a season folder per year and an episode NFO file for every video. See [TV Shows](#tv-shows).

Youtarr never creates Plex libraries. Settings > Library folders checks each connected server and lists the steps to take.

### Other Videos

#### Step 1: Create a New Library

1. In Plex, go to Settings → Manage → Libraries
2. Click "Add Library"
3. Configure as follows:
   - **Type**: Other Videos
   - **Name**: YouTube (or your preference)
   - **Language**: Your preferred language

<img width="829" height="369" alt="Plex Library Type Selection" src="https://github.com/user-attachments/assets/0a0ee8d1-e049-4a19-9430-5977464e9dde" />

#### Step 2: Select Agent

Choose the appropriate agent:
- **Agent**: Personal Media
- **Scanner**: Plex Video Files Scanner

<img width="816" height="561" alt="Plex Agent Selection" src="https://github.com/user-attachments/assets/a7650ad5-68d5-495b-957d-e42515154dbf" />

#### Step 3: Configure Agent Settings

1. After creating the library, go to its settings
2. Navigate to the "Agent" tab
3. Configure "Personal Media" agent:
   - Enable "Local Media Assets"
   - Move it to the top of the agent list
   - Optional: Enable "Prefer local metadata"

<img width="1288" height="220" alt="Plex Agent Settings" src="https://github.com/user-attachments/assets/6e796c9a-243f-4e98-8d87-1d1283e060cc" />

#### Step 4: Add Folder

Point the library to your Youtarr download directory:
- Default: `/path/to/youtube`
- Or specific subfolder: `/path/to/youtube/__kids`

A new Videos folder (added with **Add folder** on Settings > Library folders, or with **Add Subfolder**) has no directory on disk until Youtarr saves something into it (its first download, or the downloads of a channel you move into it), so add it to the library after that.

## TV Shows

A channel saved in a TV shows folder is stored as a TV show: a show folder, a `Season YYYY` folder per year, and episodes named `SYYYYEMMDDHHMM - Title [id].ext`, for example `__TV Shows/<Show>/Season 2026/S2026E09281530 - Title [id].mp4`. The episode number is the upload's month, day, hour and minute (UTC). Youtarr also writes `tvshow.nfo` in the show folder and an `.nfo` file for every episode.

### Step 1: Create the folder and switch a channel

1. In Youtarr, create a TV shows folder: Settings > Library folders > Add TV shows folder, or Channel Settings > TV Show.
2. Switch a channel to it in Channel Settings > TV Show. A channel that already has downloaded videos moves them when it switches; you review the move first (see [Moving Existing Downloads](../USAGE_GUIDE.md#moving-existing-downloads)).

### Step 2: Create the library in Plex

Youtarr does not create Plex libraries, so this step is yours. Until the library exists, episodes download but do not appear in Plex.

1. In Plex, go to Settings (wrench icon) > your server name > Manage > Libraries and click **Add Library**.
2. **Select type**: TV Shows.
3. **Add folders**: click **Browse For Media Folder** and pick the TV shows folder itself, for example `/path/to/youtube/__TV Shows`. Use the path as Plex sees it.
4. **Advanced**:
   - **Agent**: Plex NFO Series (or Plex Personal Media)
   - **Use local assets**: on. It is on by default and must stay on, so Plex uses Youtarr's artwork.
   - **Use season titles**: On, if you name seasons of a show in Youtarr (off is the default; needs the Plex NFO Series agent). See [Season names](#season-names).

Everything else keeps its default, including Use original titles. If your Plex shows a Scanner choice, pick Plex TV Series.

**Note:** Do not pick the Plex Series agent. It matches shows online and can match a channel to an unrelated TV series.

To have Plex pick up files already on disk, hover over the library, open Actions (the three dots) and choose **Scan Library Files**.

### Step 3: Plex refreshes the library by itself

Once the library exists, Youtarr maps the folder to it, so new episodes refresh that library. Youtarr does this by itself when you add the folder on the Library folders page or open the channel's TV Show settings. The Library folders page shows a **Refresh this library** button when the mapping is still missing. You can see the mapping, and change it, in Settings > Plex.

### Season names

[Shows inside a channel](../USAGE_GUIDE.md#shows-inside-a-channel) are show folders in the channel's TV shows folder, so the TV Shows library you already have shows them. Seasons you name in Youtarr are written to the show's `tvshow.nfo` and to `season.nfo` in the season folder, and Plex needs two steps of yours before it shows those names:

1. In Plex: Settings > Manage > Libraries, your TV Shows library > Edit Library > Advanced. Turn on **Use season titles**. Without it Plex keeps "Season 1", "Season 2".
2. A show Plex scans for the first time with the setting on shows its season names at once. For a show Plex already listed when you turned the setting on, the names appear once you choose **Refresh Metadata** on the show in Plex; in Youtarr's test a library scan alone did not show them. A season name you add later to a show Plex already lists needs **Refresh Metadata** on the show again: in Youtarr's test, with **Use season titles** already on, a name added later appeared only after it.

Youtarr's own test of this used the Plex NFO Series agent. In Youtarr, the info icon beside **Season names** in the show editor says the same when Plex is connected.

### Checking your setup

Settings > Library folders checks each connected server and lists what is missing or wrong for every folder: no library yet, a library of the wrong type, an agent that matches shows online, or another library that covers the same folder. Channel Settings > TV Show shows the same checks for the channel's folder.

**Note:** Avoid a library that includes a TV shows folder from a parent folder, such as a "YouTube - All" library on your whole downloads folder. Plex shows every episode there a second time.

### After a main folder move

If videos were saved directly in your downloads folder, adding a TV shows folder starts by moving them into a Videos folder (see [Moving out of the main folder](../USAGE_GUIDE.md#moving-out-of-the-main-folder)). After a move that also added a TV shows folder, a Plex library on your whole downloads folder has to show your Videos folders instead, or Plex shows every episode of the new TV shows folder a second time. A move without a TV shows folder needs no change to that library: it still shows the videos. Either way, a library pointed at one channel's folder inside the downloads folder needs that folder's new place in the Videos folder.

After a move with a TV shows folder, do these steps once the move has finished. The move's result lists them on Plex's tab (no tab when Plex is your only server) as **1. Re-point your existing library** and **2. Add a TV shows library**, with your library's name and the paths as Plex sees them, each with a copy button:

1. In Plex: Settings > Manage > Libraries, your library > Edit Library > Add folders. Add every Videos folder, the one the move went into first (`__Videos` unless you named another; for example `/path/to/youtube/__Videos` and `/path/to/youtube/__kids`), then remove the downloads folder itself (`/path/to/youtube`).
2. Create the TV Shows library for the new TV shows folder, as in [Step 2](#step-2-create-the-library-in-plex).

The result marks each step **To do**, **Done** or **Could not check**, and step 2 **1 issue** or **2 issues** when its library is there but the check lists a problem with it; **Check again** asks Plex again about both. When a step turns Done, Youtarr asks Plex to scan. If videos do not show up (the result's **Videos not showing up?**), hover over the library, open Actions (the three dots) and choose **Scan Library Files**.

### Watch state after a move

Plex keeps watch state when a file moves inside one library. The main folder move with one library on your whole downloads folder loses nothing on Plex (the review says "Plex keeps watch state through this move."), and narrowing that library afterwards keeps it too.

A channel switched between Videos and TV show moves into another library, where Plex sees new items. Once Plex has scanned them, Youtarr restores the played state and resume position of the Plex owner account; other Plex accounts are not restored on Plex ("Only the Plex owner's watch state is restored on Plex."). Youtarr tries 1, 5 and 15 minutes after the move and after every watch status sync, and gives up after 14 days. See [Watch state after a move](../USAGE_GUIDE.md#watch-state-after-a-move).

### Plex TV Series filename preset

The **Plex TV Series** preset (Settings > Core > **Naming**, **Video filename template**) only names files like episodes. It keeps working unchanged for installs that already use it. It is not the way to get TV shows: use a TV shows folder as described above.

## Youtarr Settings

### Obtaining Plex Token

#### Method 1: OAuth (Recommended)
1. In Youtarr, open Settings -> Plex
2. Click "Get Key" next to Plex API Key field
3. Log in with your Plex account
4. Authorize Youtarr
5. Token automatically populated

#### Method 2: Manual
1. Follow [official Plex token guide](https://www.plexopedia.com/plex-media-server/general/plex-token/)
2. Enter the token under Settings -> Plex

### Required Settings

Under Settings -> Plex:
- **Plex API Key**: Your X-Plex-Token
- **Plex IP**: Server IP or hostname
- **Plex Port**: Usually 32400
- **Use HTTPS**: Enable if using SSL
- **Plex YouTube Library ID**: Select your library from dropdown

### Library Refresh

Youtarr automatically:
- Triggers library scan after each download
- Updates only the affected sections
- Handles multi-library setups intelligently

## Native Playlist Sync

Once Plex is connected with the settings above, Youtarr can mirror your subscribed YouTube playlists into Plex as native playlists. Nothing extra is required for the common case: turn on a playlist's Plex sync chip in Youtarr and it appears under your account after the next sync.

### Playlist visibility scope (advanced)

Most people can ignore this. Under **Settings -> Plex -> Advanced: playlist visibility scope**, you can control which account owns Youtarr's playlists:

- **Use my Plex admin account (default)**: the normal claimed-server case. Playlists are created under your account and are visible to you.
- **Unclaimed server (anonymous LAN access)**: for an unclaimed server on your LAN, where Plex Web browses without a token. If a connection test detects an unclaimed server, Youtarr nudges you toward this option. Watch status sync also reads the anonymous session's watch state in this mode.
- **A specific Plex user account**: routes the playlists through a token you paste in.

Plex playlists are always owned by a single account, so there's no automatic "public" setting. To let another Plex user see a playlist, open it in Plex Web and share it (playlist menu -> Share), or use **Settings -> Manage Library Access -> [user] -> Media**. Youtarr can't grant per-user access for you.

Heads up: shared playlists do not appear in the recipient's **Playlists** section - Plex lists playlists shared by another account under a separate sidebar source named **Media**. If a user reports the playlist is missing even though the share looks correct, have them check there. See [Shared Playlists Don't Appear for Other Users](../TROUBLESHOOTING.md#shared-playlists-dont-appear-for-other-users-plex) for related gotchas (library access, content-rating restrictions).

For how syncing, ordering, and playlist updates work across all servers, see [Media Server Playlists](../MEDIA_SERVER_PLAYLISTS.md).

## Watch Status Sync

The same Plex connection you set up above also enables watch status sync: on a schedule (every 4 hours by default), Youtarr pulls per-video watch state from Plex and shows it as Watched chips and filters on its listing pages. Youtarr only reads it, except after a move of your downloads, when it restores the owner's watch state on the moved videos (see [Watch state after a move](#watch-state-after-a-move)).

A couple of Plex-specific details:

- The server owner's account gets full detail: played, percent watched, and last watched time.
- Other Plex accounts come from the server's play history, which only records completed plays. Those users show as watched or not, with no in-progress positions.
- On an unclaimed server (see the playlist visibility scope above), Youtarr reads the anonymous session's watch state instead.
- Plex decides when a video counts as played, not Youtarr: the **Video Played Threshold** setting under Settings -> Library (90% by default).

Settings live under **Settings -> Watch Status**, including a per-server toggle for syncing all users vs. just the owner. See [Track Watch Status from Media Servers](../USAGE_GUIDE.md#track-watch-status-from-media-servers) for the full workflow.

## Multi-Library Organization

### Why Use Multiple Libraries?

Separate content by purpose:
- Kids content with parental controls
- Music videos with different view modes
- Educational content for learning
- News/current events separately

### Setting Up Multiple Libraries

1. **Configure channel subfolders** in Youtarr:
   - Click settings icon on any channel page
   - Set custom subfolder (e.g., `__kids`, `__music`)

2. **Create separate Plex libraries**:
   ```
   Library: "YouTube - Kids" → /path/to/youtube/__kids
   Library: "YouTube - Music" → /path/to/youtube/__music
   Library: "YouTube - All" → /path/to/youtube
   ```

3. **Configure each library** with appropriate settings:
   - Kids library: Enable parental controls
   - Music library: Use music-focused view
   - Main library: Standard video view

### Directory Structure Example

See: [docs/YOUTARR_DOWNLOADS_FOLDER_STRUCTURE.md](../YOUTARR_DOWNLOADS_FOLDER_STRUCTURE.md)

## What You'll See

### Channel View
<img width="1137" height="967" alt="Plex Channel View" src="https://github.com/user-attachments/assets/c70ebfd3-2370-4ff8-89dd-88a0e2186345" />

### Video Details
<img width="1478" height="1248" alt="Plex Video Details" src="https://github.com/user-attachments/assets/f146ba72-abe0-4e4d-93bb-6f34cea8e5e5" />

### Metadata Display
- **Title**: Video title with channel prefix, from the embedded MP4 title (turn off **Channel name in embedded title** in Settings -> Core -> **Naming** for plain titles, for example in a TV Shows library)
- **Description**: Full YouTube description
- **Studio**: Channel name for grouping
- **Album**: Channel name (alternative grouping)
- **Genre**: YouTube categories
- **Release Date**: Original upload instant (UTC), or the upload date when yt-dlp does not report a timestamp
- **Poster**: Channel artwork (poster.jpg)
- **Thumbnail**: Video thumbnail

For new MP4 downloads, Youtarr embeds the full UTC upload instant (for example `2026-08-03T17:11:00Z`) when yt-dlp reports a usable timestamp, falling back to the date-only upload date otherwise. NFO release dates stay date-only for Jellyfin and Emby compatibility. Youtarr has no re-tagging feature, so previously downloaded files keep their date-only tag until they are downloaded again; refreshing the Plex library does not rewrite it.

## Tips and Best Practices

### Library Settings
1. **Enable "Local Media Assets"** in Advanced settings
2. **Set "Prefer local metadata"** for consistency
3. **Disable "Generate video preview thumbnails"** to save resources
4. **Use Collections** to group related channels

### Performance
1. **Disable real-time monitoring** for large libraries
2. **Schedule periodic scans** instead
3. **Use specific library refreshes** rather than full scans

### Organization
1. **Use consistent naming** for subfolders
2. **Plan structure early** before adding many channels
3. **Keep subfolder names simple** (no spaces or special characters)

### Network Configuration
1. **Same network**: Ensure Plex and Youtarr are on same network
2. **Firewall rules**: Allow port 32400 between containers
3. **Docker networking**: Use bridge network or host mode

## Troubleshooting

### Plex Token Issues

**Problem**: Cannot connect to Plex server

**Solutions**:
1. Verify token is valid:
   ```bash
   curl -H "X-Plex-Token: YOUR_TOKEN" http://PLEX_IP:32400/
   ```
2. Ensure using admin account token
3. Try regenerating token via OAuth

### Library Not Updating

**Problem**: New videos don't appear

**Solutions**:
1. Check Youtarr logs for scan errors
2. Manually trigger library scan in Plex
3. Verify library ID is correct in Youtarr
4. Check folder permissions

### Metadata Not Displaying

**Problem**: Videos show without metadata

**Solutions**:
1. Verify "Local Media Assets" is enabled
2. Check embedded metadata:
   ```bash
   ffprobe -v quiet -print_format json -show_format video.mp4
   ```
3. Refresh metadata for specific items
4. Clear Plex cache and rescan

### Poster Issues

**Problem**: Channel posters not showing or changing

**Known Issue**: Plex occasionally replaces poster.jpg with generated thumbnails

**Workarounds**:
1. Refresh metadata for affected channels
2. Lock poster in Plex (edit → poster → lock)
3. Ensure "Local Media Assets" is prioritized

### Permission Errors

**Problem**: Plex cannot access files

**Solutions**:
1. Check file permissions:
   ```bash
   ls -la /path/to/youtube
   ```
2. Ensure Plex user has read access
3. For Docker: Check volume mount permissions
4. Use same UID/GID for both containers

### Multi-Library Issues

**Problem**: Wrong library refreshing

**Solutions**:
1. Verify each library has unique path
2. Check library IDs in Youtarr config
3. Ensure subfolders are correctly set
4. Test with manual refresh first

### API Usage

Direct API calls for troubleshooting:
```bash
# Get libraries
curl -H "X-Plex-Token: TOKEN" \
  http://PLEX_IP:32400/library/sections

# Trigger scan
curl -X POST -H "X-Plex-Token: TOKEN" \
  http://PLEX_IP:32400/library/sections/LIBRARY_ID/refresh

# Get library items
curl -H "X-Plex-Token: TOKEN" \
  http://PLEX_IP:32400/library/sections/LIBRARY_ID/all
```
