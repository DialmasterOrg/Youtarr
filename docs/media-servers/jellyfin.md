# Jellyfin Integration Guide

Complete guide for integrating Youtarr with Jellyfin Media Server.

## Table of Contents
- [Overview](#overview)
- [Library Setup](#library-setup)
- [TV Shows](#tv-shows)
- [Metadata Configuration](#metadata-configuration)
- [Native Playlist Sync](#native-playlist-sync)
- [Channel Playlist Files (.m3u)](#channel-playlist-files-m3u)
- [Multi-Library Organization](#multi-library-organization)
- [Troubleshooting](#troubleshooting)

## Overview

Youtarr provides full Jellyfin support through:
- NFO metadata files with complete video information
- Channel poster artwork
- Optional channel and video backdrop art
- Proper folder structure for organization
- Multi-library support for content separation
- TV shows: channels saved in a TV shows folder as shows with season folders and episode NFO files (see [TV Shows](#tv-shows))
- Real-time monitoring capability
- Native playlist sync: subscribed YouTube playlists appear as Jellyfin playlists (see [Native Playlist Sync](#native-playlist-sync))

## Library Setup

### Step 1: Create a New Library

1. In Jellyfin, go to Dashboard → Libraries
2. Click "Add Media Library"
3. Configure basic settings:
   - **Content Type**: `Movies` (current recommendation; see [Choosing a library type](#choosing-a-library-type) below)
   - **Display Name**: YouTube (or your preference)

#### Choosing a library type

Youtarr writes each video as a standalone "movie" with its own NFO metadata, so two Jellyfin content types can read the library:

- **`Movies` (current recommendation)**: the most reliable option. Every video displays as a movie with full metadata and artwork. Limitation: Jellyfin will NOT automatically import Youtarr's optional per-channel `.m3u` playlist files; Jellyfin only imports playlist files from libraries whose content type is Mixed or Music. See [Channel Playlist Files (.m3u)](#channel-playlist-files-m3u).
- **`Mixed Movies and Shows`**: automatically imports the per-channel `.m3u` files as Jellyfin playlists, but comes with real risks. [Jellyfin's own documentation](https://jellyfin.org/docs/general/server/media/mixed-movies-and-shows/) says this library type "is broken and deprecated" and recommends against using it, and its TV-detection heuristics can misclassify channel content as TV series: video titles that look episode-like ("Season 3", "Episode 12") or folder names starting with digits can be picked up as episodes, and a single misdetected video folder can flip an entire channel folder into displaying as a series. This tends to work on smaller libraries and break as the library grows, since more titles means more chances for a false match.
- **`Shows`**: for TV shows folders only, where channels are saved as TV shows. See [TV Shows](#tv-shows).

### Step 2: Add Folders

Add your Youtarr download directory:
1. Click "Add" under Folders
2. Browse to your YouTube directory
3. For subfolders, add specific paths:
   - Kids: `/path/to/youtube/__kids`
   - Music: `/path/to/youtube/__music`
   - All: `/path/to/youtube`

A new Videos folder (added with **Add folder** on Settings > Library folders, or with **Add Subfolder**) has no directory on disk until Youtarr saves something into it (its first download, or the downloads of a channel you move into it), so add it to the library after that.

### Step 3: Configure Metadata Sources

In the library settings:

**Top level library settings**
1. **Preferred download language**: Your language
2. **Country**: Your country
3. **Prefer embedded titles over filenames**: Set to enabled
4. **Enable real time monitoring**: Recommended as enabled
5. **Automatically refresh metadata**: Never (metadata is all embedded/included via `.nfo`)

**Metadata downloaders** (in order):
1. Disable **ALL** metadata downloaders since metadata is included!

**Metadata savers**:
- **Disable**: Nfo

> **Warning**: Do NOT enable the Nfo metadata saver. Youtarr generates and maintains the `.nfo` file for every video it downloads. If the saver is enabled, Jellyfin will update and overwrite those files with its own data, which can cause problems for your library.

**Image fetchers**:
- Disable all internet fetchers
- Local images will be used automatically

## TV Shows

A channel saved in a TV shows folder is stored as a TV show: a show folder, a `Season YYYY` folder per year, and episodes named `SYYYYEMMDDHHMM - Title [id].ext`, for example `__TV Shows/<Show>/Season 2026/S2026E09281530 - Title [id].mp4`. The episode number is the upload's month, day, hour and minute (UTC). Youtarr also writes `tvshow.nfo` in the show folder and an `.nfo` file for every episode.

In Youtarr, create a TV shows folder (Settings > Library folders > Add TV shows folder, or Channel Settings > TV Show) and switch a channel to it in Channel Settings > TV Show. A channel that already has downloaded videos moves them when it switches; you review the move first (see [Moving Existing Downloads](../USAGE_GUIDE.md#moving-existing-downloads)).

### Library setup

Youtarr does not create Jellyfin libraries, so this step is yours. Until the library exists, episodes download but do not appear in Jellyfin.

In Jellyfin, go to Dashboard > Libraries > Libraries and click **Add Media Library**:

1. **Content type**: `Shows`. Do not use `Mixed Movies and Shows`.
2. **Folders**: click the + button and add the TV shows folder itself, for example `/path/to/youtube/__TV Shows`. Use the path as Jellyfin sees it.
3. **Metadata savers**: leave Nfo off (the default).
4. **Metadata downloaders**: turn all off, for every type listed (TV Shows, Seasons and Episodes).
5. **Image fetchers**: turn TheMovieDb and The Open Movie Database off, for every type listed.

Screen Grabber and Embedded Image Extractor can stay on. Everything else keeps its default.

**Note:** Do NOT enable the Nfo metadata saver. Jellyfin would rewrite the `.nfo` files Youtarr maintains.

To have Jellyfin pick up files already on disk, go to Dashboard > Libraries, open the library's menu (the three dots) and choose **Scan library**.

If you limit Youtarr to some libraries with **Video Library IDs** (Settings > Jellyfin), the TV library must be in that list. Otherwise new episodes wait for Jellyfin's own scan. Leave the list empty and Youtarr refreshes every library.

### Season names

[Shows inside a channel](../USAGE_GUIDE.md#shows-inside-a-channel) are show folders in the channel's TV shows folder, so the Shows library you already have shows them. Seasons you name in Youtarr are written to the show's `tvshow.nfo` and to `season.nfo` in the season folder, and Jellyfin shows the names after its next scan with the library settings above. Nothing else needs changing.

### One library per folder

Jellyfin shows a folder in one library only. A library whose folder sits inside another library's folder is skipped (the Jellyfin log says `Found duplicate path`). A Shows library for `__TV Shows` therefore stays empty while another library, for example a Movies library on your whole downloads folder, includes it.

To fix that, edit the other library: add your Videos folders one by one, then remove the downloads folder. Add first: that way the videos never drop out of Jellyfin, and their watch state stays. Then scan the TV library.

### Checking your setup

Settings > Library folders checks each connected server and lists what is missing or wrong for every folder: no library yet, a library of the wrong type, the Nfo saver on, online metadata downloaders on, a library that covers the folder from above, or a TV library missing from Video Library IDs. Channel Settings > TV Show shows the same checks for the channel's folder.

### After a main folder move

If videos were saved directly in your downloads folder, adding a TV shows folder starts by moving them into a Videos folder (see [Moving out of the main folder](../USAGE_GUIDE.md#moving-out-of-the-main-folder)). After a move that also added a TV shows folder, a Jellyfin library on your whole downloads folder has to show your Videos folders instead, or the new Shows library stays empty (see [One library per folder](#one-library-per-folder)). A move without a TV shows folder needs no change to that library: it still shows the videos. Either way, a library pointed at one channel's folder inside the downloads folder needs that folder's new place in the Videos folder.

After a move with a TV shows folder, do these steps once the move has finished. The move's result lists them on Jellyfin's tab (no tab when Jellyfin is your only server) as **1. Re-point your existing library** and **2. Add a TV shows library**, with your library's name and the paths as Jellyfin sees them, each with a copy button:

1. In Jellyfin: Dashboard > Libraries, your library > Manage library. Add every Videos folder, the one the move went into first (`__Videos` unless you named another; for example `/path/to/youtube/__Videos` and `/path/to/youtube/__kids`), then remove the downloads folder itself (`/path/to/youtube`).
2. Create the Shows library for the new TV shows folder, as in the TV Shows library setup above.

The result marks each step **To do**, **Done** or **Could not check**, and step 2 **1 issue** or **2 issues** when its library is there but the check lists a problem with it; **Check again** asks Jellyfin again about both. When a step turns Done, Youtarr asks Jellyfin to scan. If videos do not show up (the result's **Videos not showing up?**), go to Dashboard > Libraries, open the library's menu (the three dots) and choose **Scan library**.

### Watch state after a move

Jellyfin shows every moved file as a new, unwatched item, also when the file stays inside one library (the main folder move with one library on your whole downloads folder). Once Jellyfin has scanned the moved files, Youtarr restores the played state and resume position it last recorded for each user, also for a user it no longer syncs. Youtarr tries 1, 5 and 15 minutes after the move and after every watch status sync, and gives up after 14 days. Narrowing a library afterwards keeps the watch state of the videos it still shows. See [Watch state after a move](../USAGE_GUIDE.md#watch-state-after-a-move).

## Metadata Configuration

### NFO Support

Jellyfin reads NFO files containing:
- **Title**: Video title as it appears on YouTube (the NFO title never includes the channel name)
- **Plot**: Full YouTube description
- **Premiered**: Original upload date
- **Year**: Upload year
- **Studios**: Channel name
- **Genres**: YouTube categories
- **Tags**: Video keywords
- **Runtime**: Duration in minutes
- **Unique ID**: YouTube video ID

### Artwork Support

Youtarr provides:
- **`poster.jpg`**: Channel artwork in each channel folder
- **`<VIDEO NAME>.jpg`**: Video thumbnail in each video folder
- **`backdrop.jpg`**: Channel background art from the YouTube channel banner, written when "Backdrop images" is enabled in Settings -> Core -> **Media server files** (off by default)
- **`<VIDEO NAME>-backdrop.jpg`**: Per-video background art from the video thumbnail, controlled by the same setting (new downloads only)
- Proper image naming for Jellyfin recognition

## Native Playlist Sync

The library and metadata setup above is all you need for downloaded videos to show up in Jellyfin. Connecting Jellyfin in Youtarr is separate and optional: do it if you want your subscribed YouTube playlists to appear as native Jellyfin playlists, your libraries refreshed right after each download, or watch status synced into Youtarr.

### Step 1: Create a Jellyfin API key

1. In Jellyfin, go to **Dashboard -> API Keys**
2. Create a new key for Youtarr and copy it

### Step 2: Connect Jellyfin in Youtarr

1. In Youtarr, open **Settings -> Jellyfin Integration**
2. Enter the **Jellyfin URL** (e.g., `http://192.168.1.100:8096`) and the **API key** from Step 1
3. Open the **Jellyfin User** dropdown and pick the account that should own the playlists. (Youtarr loads the user list from your server; you can also enter the user ID by hand.)
4. (Optional) Enter **Video Library IDs**, separated by commas, to limit the refresh after each download to the libraries that hold your Youtarr videos. To find an ID, open the library from Jellyfin's home screen and copy the value after `topParentId=` in the address bar. Leave the field blank and Youtarr asks Jellyfin to refresh every library.
5. Click **Test Connection**, then turn on **Enable Jellyfin integration**

Once connected, open a playlist in Youtarr and turn on its Jellyfin sync chip. See [Media Server Playlists](../MEDIA_SERVER_PLAYLISTS.md) for how syncing, ordering, and updates work.

Connecting Jellyfin also makes new downloads show up sooner: whenever a download job adds videos, Youtarr asks Jellyfin to refresh its libraries (once per job), so you don't have to wait for real-time monitoring or the next scheduled scan. Real-time monitoring often misses changes on network shares and Docker bind mounts. A failed refresh is only logged as a warning; the download itself is unaffected.

Connecting Jellyfin also enables watch status sync: Youtarr periodically pulls per-video watch state (played, percent watched, last watched) for every user on the server and shows it as Watched chips and filters on its listing pages. Youtarr only reads it, except after a move of your downloads, when it restores the watch state of the moved videos (see [Watch state after a move](#watch-state-after-a-move)). Jellyfin decides when a video counts as played: **Maximum resume percentage** under Server -> Playback -> Resume. Settings live under **Settings -> Watch Status**; see [Track Watch Status from Media Servers](../USAGE_GUIDE.md#track-watch-status-from-media-servers).

Videos inside Jellyfin Collections remain available for watch status and native playlist sync with **Group movies into collections** enabled. You do not need to change that display setting.

### Visibility

A playlist marked **Public** in Youtarr is visible to all users on the server; a **Private** one is visible only to the configured user account.

## Channel Playlist Files (.m3u)

Separately from playlist sync, each channel has an optional "Generate channel playlist file (.m3u)" setting that writes a `<Channel Name>.m3u` playlist at the top of the channel folder (see [Channel playlist file](../USAGE_GUIDE.md#channel-playlist-file-m3u)).

Whether Jellyfin picks that file up as a playlist depends entirely on the library's content type:

- **Mixed Movies and Shows**: Jellyfin imports the file automatically as a (read-only) playlist during library scans, and picks up changes on later scans.
- **Movies**: Jellyfin ignores the file. This is expected; Jellyfin only imports playlist files from Mixed or Music libraries.

A channel whose Download Type is **Video + MP3** also gets a `<Channel Name> (MP3).m3u` in the same folder, listing its MP3s, while `<Channel Name>.m3u` lists the videos.

If you keep the recommended Movies library type, you can still use the file outside Jellyfin: any `.m3u`-capable player (VLC, mpv, Kodi) opens it directly, or a third-party tool such as [m3u-to-jellyfin](https://github.com/warreth/m3u-to-jellyfin) can import it into Jellyfin as a native, editable playlist via the API.

## Multi-Library Organization

### Creating Separate Libraries

Organize content by type:

1. **Create multiple libraries**:
   ```
   Library: "YouTube - Kids"
   Path: /path/to/youtube/__kids

   Library: "YouTube - Music"
   Path: /path/to/youtube/__music

   Library: "YouTube - General"
   Path: /path/to/youtube
   ```

2. **Configure each library** independently:
   - Kids: Enable parental ratings
   - Music: Music-focused display options
   - General: Standard movie library settings

### Benefits

- **Access Control**: Different user permissions per library
- **Organization**: Easier content discovery
- **Performance**: Faster scanning of specific content
- **Customization**: Different metadata settings per type

### Initial Setup

1. **Start Small**: Test with one channel first
2. **Verify NFO Generation**: Check files exist before scanning
3. **Plan Structure**: Organize subfolders before adding channels
4. **Test Permissions**: Ensure Jellyfin can read all files

## Troubleshooting

### Metadata Missing

**Problem**: Videos appear but lack descriptions/details

**Solutions**:
1. Verify NFO reader is enabled
2. Check NFO file content:
   ```bash
   cat "/path/to/video.nfo"
   ```
3. Disable other metadata providers
4. Manually refresh metadata for items

### Channel .m3u Not Appearing as a Playlist

**Problem**: A channel's "Generate channel playlist file (.m3u)" setting is on and the file exists on disk, but no playlist shows up in Jellyfin

**Cause**: The library's content type is `Movies`. Jellyfin only imports playlist files from Mixed or Music libraries; this is expected behavior, not a bug. See [Channel Playlist Files (.m3u)](#channel-playlist-files-m3u) for alternatives.

### Channel Displays as a TV Series

**Problem**: In a `Mixed Movies and Shows` library, a channel (or some of its videos) shows up as a TV series with seasons/episodes and broken metadata

**Cause**: Jellyfin's mixed-library TV-detection heuristics misread episode-like video titles or folder names starting with digits. Jellyfin has deprecated this library type.

**Solution**: Change the library's content type to `Movies` (or recreate the library as `Movies`) and rescan. Channel `.m3u` playlists will no longer auto-import; see [Choosing a library type](#choosing-a-library-type) for the tradeoff.

### TV Library Is Empty

**Problem**: A Shows library for a TV shows folder has nothing in it, while the episodes appear in another library

**Cause**: Another library includes the TV shows folder, usually a library on the whole downloads folder. Jellyfin shows a folder in one library only.

**Solution**: Edit the other library: add your Videos folders one by one, then remove the downloads folder, then scan. See [One library per folder](#one-library-per-folder).

### Poster Issues

**Problem**: Channel/video posters not displaying

**Solutions**:
1. Check poster.jpg exists in channel folders
2. Check that video file .jpg files exist in video folders
2. Verify image permissions:
   ```bash
   ls -la /path/to/channel/poster.jpg
   ```
3. Clear cache and rescan
4. Check image format (JPEG required)

## File Structure

See [docs/YOUTARR_DOWNLOADS_FOLDER_STRUCTURE.md](../YOUTARR_DOWNLOADS_FOLDER_STRUCTURE.md)
