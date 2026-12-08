# Kodi Integration Guide

Complete guide for integrating Youtarr with Kodi media center.

## Table of Contents
- [Overview](#overview)
- [Library Setup](#library-setup)
- [TV Shows](#tv-shows)
- [Metadata Configuration](#metadata-configuration)
- [Multi-Library Organization](#multi-library-organization)
- [Playlist Files (.m3u)](#playlist-files-m3u)
- [File Structure](#file-structure)
- [Troubleshooting](#troubleshooting)

## Overview

Youtarr provides comprehensive Kodi support through:
- NFO metadata files for each video
- Channel poster artwork (poster.jpg)
- Proper folder organization
- Full metadata including descriptions, dates, and tags
- Multi-source support for content organization

## Library Setup

### Step 1: Add Video Source

1. Navigate to Videos → Files → Add videos...
2. Browse to your Youtarr download directory
3. Enter a name for this media source (e.g., "YouTube")

### Step 2: Set Content Type

When prompted for content type:
1. Select **Movies** as the content type
2. Choose information provider:
   - **Recommended**: Local information only
   - **Alternative**: Local NFO files (if available as option)

### Step 3: Configure Scraper Settings

Configure the following settings:
- **Movies are in separate folders that match the movie title**: Yes
- **Scan recursively**: Yes
- **Selected folder contains a single video**: No
- **Exclude path from library updates**: No

## TV Shows

A channel saved in a TV shows folder is stored as a TV show: a show folder, a `Season YYYY` folder per year, and episodes named `SYYYYEMMDDHHMM - Title [id].ext`, for example `__TV Shows/<Show>/Season 2026/S2026E09281530 - Title [id].mp4`. The episode number is the upload's month, day, hour and minute (UTC). Youtarr also writes `tvshow.nfo` in the show folder and an `.nfo` file for every episode.

In Youtarr, create a TV shows folder (Settings > Library folders > Add TV shows folder, or Channel Settings > TV Show) and switch a channel to it in Channel Settings > TV Show. A channel that already has downloaded videos moves them when it switches; you review the move first (see [Moving Existing Downloads](../USAGE_GUIDE.md#moving-existing-downloads)).

Youtarr does not set up Kodi, so this step is yours. To add a TV shows folder to Kodi, add a video source:

1. **Folder**: the TV shows folder itself, for example `/path/to/youtube/__TV Shows`.
2. **Source type**: TV shows.
3. **Information provider**: Local information only.

Keep your Videos folders in a separate Movies source.

[Shows inside a channel](../USAGE_GUIDE.md#shows-inside-a-channel) are show folders in the same TV shows folder, with numbers of at least two digits such as `Season 10/S10E05 - Episode title [id].mp4`, so the same source picks them up. Seasons you name in Youtarr are written to the show's `tvshow.nfo` and to `season.nfo` in the season folder; whether Kodi shows those names was not tested.

**Note:** Youtarr's library check does not cover Kodi. Kodi takes the season and episode from the file name and scans the rest of the name for a second `SxxEyy`, so a video titled "Breaking Bad S05E14 Reaction" may show up as an extra, phantom episode. Kodi was not part of Youtarr's media server tests.

## Metadata Configuration

### NFO Support

Youtarr generates comprehensive NFO files containing:
- **Title**: Video title as it appears on YouTube (the NFO title never includes the channel name)
- **Plot**: Full video description
- **Premiered**: Original YouTube upload date
- **Year**: Upload year
- **Studio**: Channel name
- **Genre**: YouTube categories
- **Tag**: Video keywords (all of them; only the embedded MP4 metadata caps keywords at 10)
- **Runtime**: Video duration in minutes
- **Uniqueid**: YouTube video ID

### Poster Artwork

Channel posters (poster.jpg) are:
- Automatically generated for each channel
- Displayed in folder view
- Used as fallback artwork
- Updated when channel avatar changes

### Metadata Settings

In Kodi settings:
1. **Enable**: Use folder names for lookups
2. **Disable**: All online scrapers
3. **Enable**: Prefer local information

## Multi-Library Organization

### Creating Multiple Sources

Organize content by type using subfolders:

1. **Add separate video sources** for each subfolder:
   ```
   Source 1: "YouTube - Kids" → /path/to/youtube/__kids
   Source 2: "YouTube - Music" → /path/to/youtube/__music
   Source 3: "YouTube - General" → /path/to/youtube
   ```
   A new Videos folder (added with **Add folder** on Settings > Library folders, or with **Add Subfolder**) has no directory on disk until Youtarr saves something into it (its first download, or the downloads of a channel you move into it), so add its source after that.

2. **Configure each source** independently:
   - Kids: Family-friendly settings
   - Music: Music visualization options
   - General: Standard video settings

### Benefits of Multiple Sources

- **Organization**: Easy navigation to specific content
- **Permissions**: Different access levels per source
- **Views**: Custom view modes per content type
- **Scanning**: Faster updates for specific sources

## Playlist Files (.m3u)

Youtarr doesn't push native playlists into Kodi the way it does for Plex, Jellyfin, and Emby. If you subscribe to YouTube playlists, Youtarr writes a standard `.m3u` file for each one into a `__playlists__` folder next to your videos. Import that file as a playlist source in Kodi to get the same list. See [Media Server Playlists](../MEDIA_SERVER_PLAYLISTS.md#m3u-fallback) for details.

Channels can also write their own `.m3u`: enable "Generate channel playlist file (.m3u)" in a channel's settings and Youtarr writes a `<Channel Name>.m3u` at the top of that channel's folder, importable into Kodi the same way.

For a playlist or channel whose Download Type is **Video + MP3**, Youtarr writes two files: the regular `.m3u` lists the videos and a second one ending in `(MP3).m3u` lists the MP3s, so you can import the MP3 list as a music playlist.

## File Structure

See [docs/YOUTARR_DOWNLOADS_FOLDER_STRUCTURE.md](../YOUTARR_DOWNLOADS_FOLDER_STRUCTURE.md)

## Troubleshooting

### Videos Not Appearing

**Problem**: Videos don't show in library after scanning

**Solutions**:
1. Verify content type is set to "Movies"
2. Check that NFO files exist:
   ```bash
   find /path/to/youtube -name "*.nfo" | head -5
   ```
3. Clean and rescan library
4. Check Kodi log for errors

### Metadata Not Displaying

**Problem**: Videos appear but without descriptions/details

**Solutions**:
1. Confirm NFO support is enabled
2. Verify NFO file format:
   ```bash
   cat "video.nfo" | head -20
   ```
3. Check scraper is set to "Local information only"
4. Refresh individual items

### Poster Issues

**Problem**: Channel posters not showing

**Solutions**:
1. Verify poster.jpg exists in channel folders
2. Check image permissions and format
3. Clear thumbnail cache and rescan
4. Try different view mode

### Special Characters

**Problem**: Titles with special characters display incorrectly

**Solutions**:
1. Ensure Kodi language is set correctly
2. Check NFO encoding (should be UTF-8)
3. Verify filesystem supports Unicode
4. Update Kodi to latest version

### Duplicate Entries

**Problem**: Videos appear multiple times

**Solutions**:
1. Check for duplicate source paths
2. Clean library before rescanning
3. Verify no symbolic links causing loops
4. Remove and re-add source
