# Emby Integration Guide

Complete guide for integrating Youtarr with Emby Media Server.

## Table of Contents
- [Overview](#overview)
- [Library Setup](#library-setup)
- [TV Shows](#tv-shows)
- [Metadata Configuration](#metadata-configuration)
- [Native Playlist Sync](#native-playlist-sync)
- [Channel Playlist Files (.m3u)](#channel-playlist-files-m3u)
- [Multi-Library Organization](#multi-library-organization)
- [Advanced Settings](#advanced-settings)
- [Troubleshooting](#troubleshooting)

## Overview

Youtarr provides comprehensive Emby support through:
- NFO metadata files with complete video information
- Channel poster artwork
- Optional channel and video backdrop art
- Embedded MP4 metadata
- Multi-library support for content organization
- TV shows: channels saved in a TV shows folder as shows with season folders and episode NFO files (see [TV Shows](#tv-shows))
- Compatible folder structure
- Native playlist sync: subscribed YouTube playlists appear as Emby playlists (see [Native Playlist Sync](#native-playlist-sync))

## Library Setup

### Step 1: Add New Library

1. In Emby, go to Settings → Library
2. Click "Add Media Library"
3. Select library type:
   - **Type**: `Movies` (current recommendation; see [Choosing a library type](#choosing-a-library-type) below)
   - **Display Name**: YouTube (or your preference)

#### Choosing a library type

Youtarr writes each video as a standalone "movie" with its own NFO metadata, so two Emby library types can read the library:

- **`Movies` (current recommendation)**: the most reliable option. Every video displays as a movie with full metadata and artwork. Limitation: Emby will NOT automatically import Youtarr's optional per-channel `.m3u` playlist files as playlists; that only happens in Mixed Content libraries. See [Channel Playlist Files (.m3u)](#channel-playlist-files-m3u).
- **`Mixed Content`**: automatically imports the per-channel `.m3u` files as Emby playlists, but [Emby's own documentation](https://emby.media/support/articles/Library-Setup.html) notes that "support for mixed content is limited", and its TV-detection heuristics can misclassify channel content as TV series: video titles that look episode-like ("Season 3", "Episode 12") can be picked up as episodes and display with wrong metadata. This tends to work on smaller libraries and break as the library grows, since more titles means more chances for a false match.
- **`TV shows`**: for TV shows folders only, where channels are saved as TV shows. See [TV Shows](#tv-shows).

### Step 2: Add Media Folders

Configure folder settings:
1. Click "Add" to add folder
2. Browse to your Youtarr download directory
3. For specific content types, use subfolders associated to different libraries:
   - `/path/to/youtube/__kids`
   - `/path/to/youtube/__music`
   - `/path/to/youtube` (all content)

A new Videos folder (added with **Add folder** on Settings > Library folders, or with **Add Subfolder**) has no directory on disk until Youtarr saves something into it (its first download, or the downloads of a channel you move into it), so add it to the library after that.

### Step 3: Configure Library Settings

In the library configuration:

**Metadata downloaders**:
1. **NFO** (enable and move to top)
2. Disable all internet providers (TheMovieDb, etc.)

**Metadata savers**:
- **Disable**: Nfo ("Save metadata to NFO")

> **Warning**: Do NOT enable Emby's Nfo metadata saver. Youtarr generates and maintains the `.nfo` file for every video it downloads. If the saver is enabled, Emby will update and overwrite those files with its own data (for example, incorrectly guessed season/episode tags), which can cause problems for your library.

**Image fetchers**:
- **Local Images** (enable)
- Disable all internet image providers

**Advanced Settings**:
- **Save artwork and metadata into media folders**: No (see the Nfo saver warning above)
- **Prefer embedded metadata**: Yes
- **Enable real-time monitoring**: Optional

## TV Shows

A channel saved in a TV shows folder is stored as a TV show: a show folder, a `Season YYYY` folder per year, and episodes named `SYYYYEMMDDHHMM - Title [id].ext`, for example `__TV Shows/<Show>/Season 2026/S2026E09281530 - Title [id].mp4`. The episode number is the upload's month, day, hour and minute (UTC). Youtarr also writes `tvshow.nfo` in the show folder and an `.nfo` file for every episode.

In Youtarr, create a TV shows folder (Settings > Library folders > Add TV shows folder, or Channel Settings > TV Show) and switch a channel to it in Channel Settings > TV Show. A channel that already has downloaded videos moves them when it switches; you review the move first (see [Moving Existing Downloads](../USAGE_GUIDE.md#moving-existing-downloads)).

### Library setup

Youtarr does not create Emby libraries, so this step is yours. Until the library exists, episodes download but do not appear in Emby.

In Emby, go to Settings (gear icon) > Emby Server > Library and click **New Library**:

1. **Content type**: `TV shows`. Do not use `Mixed content`.
2. **Folders**: click **Add** and pick the TV shows folder itself, for example `Q:\Youtube\__TV Shows`. Use the path as Emby sees it.
3. **Metadata Readers**: leave Nfo on (the default).
4. **Metadata Savers**: leave Nfo off (the default).
5. **Metadata Downloaders**: turn all off, for every type listed (Series, Season and Episode).
6. **Image Fetchers**: turn TheTVDB, FanArt, TheMovieDb and The Open Movie Database off, for every type listed.

Image Capture can stay on. Everything else keeps its default.

**Note:** Do NOT enable Emby's Nfo metadata saver. Emby would rewrite the `.nfo` files Youtarr maintains.

To have Emby pick up files already on disk, right-click the library card and choose **Scan Library Files**.

If you limit Youtarr to some libraries with **Video Library IDs** (Settings > Emby), the TV library must be in that list. Otherwise new episodes wait for Emby's own scan. Leave the list empty and Youtarr refreshes every library.

### Season names

[Shows inside a channel](../USAGE_GUIDE.md#shows-inside-a-channel) are show folders in the channel's TV shows folder, so the TV shows library you already have shows them. Seasons you name in Youtarr are written to the show's `tvshow.nfo` and to `season.nfo` in the season folder, and Emby shows them with the library settings above. Emby's metadata refresh lags its file scan: right after the first scan a named season can still read "Season 2", and in Youtarr's test the name showed after a second scan a minute later.

### One library per folder

Emby shows a folder in one library only. A TV shows library for `__TV Shows` therefore stays empty while another library, for example a Movies library on your whole downloads folder, includes it.

To fix that, edit the other library: add your Videos folders one by one, then remove the downloads folder. Add first: that way the videos never drop out of Emby, and their watch state stays. Then scan the TV library.

### Checking your setup

Settings > Library folders checks each connected server and lists what is missing or wrong for every folder: no library yet, a library of the wrong type, the Nfo saver on, online metadata downloaders on, a library that covers the folder from above, or a TV library missing from Video Library IDs. Channel Settings > TV Show shows the same checks for the channel's folder.

### After a main folder move

If videos were saved directly in your downloads folder, adding a TV shows folder starts by moving them into a Videos folder (see [Moving out of the main folder](../USAGE_GUIDE.md#moving-out-of-the-main-folder)). After a move that also added a TV shows folder, an Emby library on your whole downloads folder has to show your Videos folders instead, or the new TV shows library stays empty (see [One library per folder](#one-library-per-folder)). A move without a TV shows folder needs no change to that library: it still shows the videos. Either way, a library pointed at one channel's folder inside the downloads folder needs that folder's new place in the Videos folder.

After a move with a TV shows folder, do these steps once the move has finished. The move's result lists them on Emby's tab (no tab when Emby is your only server) as **1. Re-point your existing library** and **2. Add a TV shows library**, with your library's name and the paths as Emby sees them, each with a copy button:

1. In Emby: Settings > Library, your library > Edit. Add every Videos folder, the one the move went into first (`__Videos` unless you named another; for example `Q:\Youtube\__Videos` and `Q:\Youtube\__kids`), then remove the downloads folder itself (`Q:\Youtube`).
2. Create the TV shows library for the new TV shows folder, as in the TV Shows library setup above.

The result marks each step **To do**, **Done** or **Could not check**, and step 2 **1 issue** or **2 issues** when its library is there but the check lists a problem with it; **Check again** asks Emby again about both. When a step turns Done, Youtarr asks Emby to scan. If videos do not show up (the result's **Videos not showing up?**), right-click the library card and choose **Scan Library Files**.

### Watch state after a move

Emby shows every moved file as a new, unwatched item, also when the file stays inside one library (the main folder move with one library on your whole downloads folder). Once Emby has scanned the moved files, Youtarr restores the played state and resume position it last recorded for each user, also for a user it no longer syncs. Youtarr tries 1, 5 and 15 minutes after the move and after every watch status sync, and gives up after 14 days. Narrowing a library afterwards keeps the watch state of the videos it still shows. See [Watch state after a move](../USAGE_GUIDE.md#watch-state-after-a-move).

## Metadata Configuration

### NFO Support

Emby reads comprehensive NFO files containing:
- **Title**: Video title as it appears on YouTube (the NFO title never includes the channel name)
- **Plot**: Complete YouTube description
- **Premiered**: Original upload date
- **Year**: Upload year (keeps Emby's production year accurate for sorting)
- **Studios**: Channel/creator name
- **Genres**: YouTube categories
- **Tags**: Video keywords and topics
- **Runtime**: Video duration
- **Unique ID**: YouTube video identifier

### Artwork Configuration

Youtarr provides:
- **`poster.jpg`**: Channel artwork in channel folders
- **`<VIDEO NAME>.jpg`**: Video thumbnails in video folders
- **`backdrop.jpg`**: Channel background art from the YouTube channel banner, written when "Backdrop images" is enabled in Settings -> Core -> **Media server files** (off by default)
- **`<VIDEO NAME>-backdrop.jpg`**: Per-video background art from the video thumbnail, controlled by the same setting (new downloads only)
- Proper naming conventions for Emby recognition

### Embedded Metadata

MP4 files include:
- Title and description
- Upload date
- Channel information
- Genre/category tags
- Ensures basic info even without NFO

## Native Playlist Sync

The library and metadata setup above is all you need for downloaded videos to show up in Emby. Connecting Emby in Youtarr is separate and optional: do it if you want your subscribed YouTube playlists to appear as native Emby playlists, your libraries refreshed right after each download, or watch status synced into Youtarr.

### Step 1: Create an Emby API key

1. In Emby, go to **Settings -> Advanced -> API Keys**
2. Create a new key for Youtarr and copy it

### Step 2: Connect Emby in Youtarr

1. In Youtarr, open **Settings -> Emby Integration**
2. Enter the **Emby URL** and the **API key** from Step 1
3. Open the **Emby User** dropdown and pick the account that should own the playlists. (Youtarr loads the user list from your server; you can also enter the user ID by hand.)
4. (Optional) Enter **Video Library IDs**, separated by commas, to limit the refresh after each download to the libraries that hold your Youtarr videos. To find an ID, open the library from Emby's home screen and copy the value after `parentId=` in the address bar (a short number, not the longer `serverId`). Leave the field blank and Youtarr asks Emby to refresh every library.
5. Click **Test Connection**, then turn on **Enable Emby integration**

Once connected, open a playlist in Youtarr and turn on its Emby sync chip. See [Media Server Playlists](../MEDIA_SERVER_PLAYLISTS.md) for how syncing, ordering, and updates work.

Connecting Emby also makes new downloads show up sooner: whenever a download job adds videos, Youtarr asks Emby to refresh its libraries (once per job), so you don't have to wait for real-time monitoring or the next scheduled scan. Real-time monitoring often misses changes on network shares and Docker bind mounts. A failed refresh is only logged as a warning; the download itself is unaffected.

Connecting Emby also enables watch status sync: Youtarr periodically pulls per-video watch state (played, percent watched, last watched) for every user on the server and shows it as Watched chips and filters on its listing pages. Youtarr only reads it, except after a move of your downloads, when it restores the watch state of the moved videos (see [Watch state after a move](#watch-state-after-a-move)). Emby decides when a video counts as played: edit the library and set **Max resume percentage**; stop after that point and the title counts as fully played. Settings live under **Settings -> Watch Status**; see [Track Watch Status from Media Servers](../USAGE_GUIDE.md#track-watch-status-from-media-servers).

### Visibility

A playlist marked **Public** in Youtarr is created as a server-wide (shared) Emby playlist that all users can see; a **Private** one is owned by the configured user account only. Emby sets this when the playlist is created, so changing Public/Private for a playlist that already exists takes effect on the next sync that recreates it. Emby also shows shared playlists as read-only, which is expected: Youtarr owns these playlists and rewrites them on every sync.

## Channel Playlist Files (.m3u)

Separately from playlist sync, each channel has an optional "Generate channel playlist file (.m3u)" setting that writes a `<Channel Name>.m3u` playlist at the top of the channel folder (see [Channel playlist file](../USAGE_GUIDE.md#channel-playlist-file-m3u)).

Whether Emby picks that file up as a playlist depends on the library type:

- **Mixed Content**: Emby imports the file automatically as a (read-only) playlist during library scans, and picks up changes on later scans.
- **Movies**: Emby ignores the file. This is expected behavior, not a bug.

A channel whose Download Type is **Video + MP3** also gets a `<Channel Name> (MP3).m3u` in the same folder, listing its MP3s, while `<Channel Name>.m3u` lists the videos.

If you keep the recommended Movies library type, you can still open the file directly in any `.m3u`-capable player (VLC, mpv, Kodi).

## Multi-Library Organization

### Setting Up Multiple Libraries

Create content-specific libraries:

1. **Library Structure**:
   ```
   "YouTube - Kids" → /youtube/__kids
   "YouTube - Music" → /youtube/__music
   "YouTube - Education" → /youtube/__education
   "YouTube - General" → /youtube
   ```

2. **Configure Each Library**:
   - Kids: Parental controls enabled
   - Music: Music visualization options
   - Education: Documentary settings
   - General: Standard movie configuration

### Benefits of Separation

- **Access Control**: User-specific library access
- **Organization**: Easier content discovery
- **Performance**: Faster targeted scans
- **Customization**: Per-library settings

## Advanced Settings

### Library Options

Configure in Advanced settings:

**Content**:
- **Preferred download language**: Your language
- **Country**: Your region
- **Rating country**: For parental controls

**Display**:
- **Date added behavior**: Use file creation date
- **Enable chapter image extraction**: No (not needed)
- **Extract chapter images during scan**: No

**Real-time Monitoring**:
- Enable for immediate updates
- Disable for better performance with large libraries

### Metadata Options

**Metadata Settings**:
- **Prefer local metadata**: Yes
- **Save metadata within media folders**: No (Emby would overwrite Youtarr's `.nfo` files; see the Nfo saver warning in [Library Setup](#library-setup))
- **Save subtitles within media folders**: Yes (if using)

**Image Settings**:
- **Save artwork within media folders**: No (see the Nfo saver warning in [Library Setup](#library-setup))
- **Download images in advance**: Your preference
- **Enable thumbnail generation**: Optional

## Troubleshooting

### Videos Not Appearing

**Problem**: Library scan completes but videos missing

**Solutions**:
1. Verify library type is "Movies"
2. Check NFO files exist:
   ```bash
   find /path/to/youtube -name "*.nfo" -type f
   ```
3. Ensure NFO metadata source is enabled
4. Review Emby logs:
   ```bash
   tail -f /var/lib/emby/logs/embyserver.txt
   ```

### Channel .m3u Not Appearing as a Playlist

**Problem**: A channel's "Generate channel playlist file (.m3u)" setting is on and the file exists on disk, but no playlist shows up in Emby

**Cause**: The library type is `Movies`. Emby only imports playlist files from Mixed Content libraries; this is expected behavior, not a bug. See [Channel Playlist Files (.m3u)](#channel-playlist-files-m3u) for alternatives.

### Channel Displays as a TV Series

**Problem**: In a `Mixed Content` library, a channel (or some of its videos) shows up as a TV series with seasons/episodes and broken metadata

**Cause**: Emby's mixed-library TV-detection heuristics misread episode-like video titles. Emby's own documentation notes that support for mixed content is limited.

**Solution**: Change the library to `Movies` (or recreate it as `Movies`) and rescan. Channel `.m3u` playlists will no longer auto-import; see [Choosing a library type](#choosing-a-library-type) for the tradeoff.

### Metadata Not Loading

**Problem**: Videos appear without descriptions

**Solutions**:
1. Confirm NFO reader is first in providers
2. Verify NFO content:
   ```bash
   xmllint --noout /path/to/video.nfo
   ```
3. Check "Prefer embedded metadata" is enabled
4. Manually refresh metadata for items

### Artwork Issues

**Problem**: Missing channel or video posters

**Solutions**:
1. Verify poster.jpg files exist:
2. Check image permissions and format
3. Clear Emby cache:
   - Dashboard → Advanced → Clear Cache
4. Rescan library with "Replace all metadata"

### Permission Denied

**Problem**: Emby cannot access media files

**Solutions**:
1. Check file permissions:
   ```bash
   ls -la /path/to/youtube
   ```
2. Fix ownership if needed:
   ```bash
   sudo chown -R emby:emby /path/to/youtube
   ```
3. For Docker: Verify volume permissions
4. Check SELinux/AppArmor if applicable

### TV Library Is Empty

**Problem**: A TV shows library for a TV shows folder has nothing in it, while the episodes appear in another library

**Cause**: Another library includes the TV shows folder, usually a library on the whole downloads folder. Emby shows a folder in one library only.

**Solution**: Edit the other library: add your Videos folders one by one, then remove the downloads folder, then scan. See [One library per folder](#one-library-per-folder).

### Duplicate Entries

**Problem**: Videos appear multiple times

**Solutions**:
1. Check for overlapping library paths
2. Remove duplicate library entries
3. Clean library: Dashboard → Scheduled Tasks → Clean Database
4. Verify no symbolic link loops

## File Structure Example

See [Youtarr Downloads Folder Structure](../YOUTARR_DOWNLOADS_FOLDER_STRUCTURE.md)
