import React, { useState } from 'react';
import { Box, IconButton, Typography } from '../../ui';
import { Copy } from '../../../lib/icons';

const TITLE = 'Your step: add a TV library on your media server';
const INTRO =
  'Youtarr does not create media server libraries. Until a TV library points at this folder, episodes download but do not appear as a show.';
const PATH_NOTE = 'This is the path inside Youtarr. The path on your media server may be different.';
const PLEX_STEP =
  'In Plex: add a TV Shows library for this folder. Scanner: Plex TV Series. Agent: Plex NFO Series or Plex Personal Media.';
const JELLYFIN_EMBY_STEP =
  'In Jellyfin or Emby: add a Shows library (Emby: TV Shows) for this folder, with NFO saving off and all metadata downloaders and image fetchers off. On Emby, keep the NFO metadata reader on.';
const COPIED_MESSAGE = 'Copied';
const COPY_BLOCKED_MESSAGE = 'Your browser blocked copying. Select the text and copy it yourself.';

export interface TvLibraryNoteProps {
  /** The TV folder's path inside Youtarr; null when it is not known yet */
  folderPath: string | null;
}

/** The media server library the user must add for a TV folder; Youtarr cannot add it for them. */
function TvLibraryNote({ folderPath }: TvLibraryNoteProps) {
  const [copyStatus, setCopyStatus] = useState<string | null>(null);

  const copyPath = async (path: string) => {
    try {
      // navigator.clipboard is undefined on plain http, except on localhost.
      await navigator.clipboard.writeText(path);
      setCopyStatus(COPIED_MESSAGE);
    } catch {
      setCopyStatus(COPY_BLOCKED_MESSAGE);
    }
  };

  return (
    <Box className="flex flex-col gap-2 rounded-[var(--radius-ui)] bg-muted p-3">
      <Typography variant="body2" className="font-semibold">
        {TITLE}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {INTRO}
      </Typography>
      {folderPath && (
        <Box className="flex flex-col gap-1">
          <Box className="flex items-center gap-1">
            <code className="break-all font-mono text-sm">{folderPath}</code>
            <IconButton size="small" aria-label="Copy folder path" onClick={() => { void copyPath(folderPath); }}>
              <Copy aria-hidden="true" />
            </IconButton>
          </Box>
          {copyStatus && (
            <Typography variant="caption" color="text.secondary" role="status">
              {copyStatus}
            </Typography>
          )}
          <Typography variant="caption" color="text.secondary">
            {PATH_NOTE}
          </Typography>
        </Box>
      )}
      <Typography variant="body2" color="text.secondary">
        {PLEX_STEP}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {JELLYFIN_EMBY_STEP}
      </Typography>
    </Box>
  );
}

export default TvLibraryNote;
