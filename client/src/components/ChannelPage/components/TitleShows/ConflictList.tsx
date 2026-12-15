import React from 'react';
import { Box, Button, Typography } from '../../../ui';
import { TitleShowConflict } from '../../../../types/titleShows';

// A fixed sentence: the server never sends the classification error's own text (it can carry internal paths).
const NOT_CHECKED_LINE = 'Its title could not be checked against the shows. Check again; if it keeps failing, see Youtarr\'s log.';
const IGNORED_STATE = 'Ignored, so it isn\'t downloaded.';
const USER_IGNORED_STATE = 'You ignored it.';
const NO_LONGER_DOWNLOADED_STATE = 'This copy is no longer downloaded.';

export const downloadedDuplicateState = (channelName: string): string =>
  `Downloaded duplicate: kept as an episode of ${channelName}'s own show.`;

function episodeCode(season: number | null, episode: number | null): string {
  if (season === null || episode === null) return 'its episode';
  return `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
}

function describe(conflict: TitleShowConflict, channelName: string): string {
  if (conflict.kind === 'classification_error') return NOT_CHECKED_LINE;
  const holder = conflict.duplicateOfTitle || conflict.duplicateOf;
  let state = USER_IGNORED_STATE;
  if (conflict.downloaded) state = downloadedDuplicateState(channelName);
  else if (conflict.suppressed) state = IGNORED_STATE;
  // A videos row without a downloaded file: the copy was deleted or its file is missing.
  else if (conflict.videoId !== null) state = NO_LONGER_DOWNLOADED_STATE;
  const period = /[.!?]$/.test((holder ?? '').trimEnd()) ? '' : '.';
  return `Duplicate of ${episodeCode(conflict.season, conflict.episode)}: ${holder}${period} ${state}`;
}

interface ConflictListProps {
  conflicts: TitleShowConflict[];
  busy: boolean;
  /** For the channel's own show, where a downloaded duplicate is kept */
  channelName: string;
  /** "Use this copy instead": the duplicate takes the number */
  onUseCopy: (conflict: TitleShowConflict) => void;
  /** "Not a duplicate": assign the video by hand (no button without it) */
  onAssign?: (conflict: TitleShowConflict) => void;
  /** Delete a downloaded duplicate's files */
  onDelete: (conflict: TitleShowConflict) => void;
  /** Classify the channel's titles again */
  onRecheck: () => void;
}

/** A channel's duplicate episodes and titles that could not be classified, with what can be done about them. */
function ConflictList({ conflicts, busy, channelName, onUseCopy, onAssign, onDelete, onRecheck }: ConflictListProps) {
  if (conflicts.length === 0) return null;
  return (
    <Box className="flex flex-col gap-2">
      <Typography variant="body2" className="font-semibold">Duplicates and errors</Typography>
      <ul aria-label="Duplicates and errors" className="max-h-[280px] divide-y divide-border overflow-auto">
        {conflicts.map((conflict) => (
          <li key={conflict.youtubeId} className="flex flex-col gap-1 py-2">
            <Typography variant="body2" className="break-words">{conflict.title || conflict.youtubeId}</Typography>
            <Typography variant="caption" color="text.secondary">{describe(conflict, channelName)}</Typography>
            <Box className="flex flex-wrap gap-2">
              {conflict.kind === 'duplicate' ? (
                <>
                  <Button size="small" variant="outlined" disabled={busy} onClick={() => onUseCopy(conflict)}>Use this copy instead</Button>
                  {onAssign && (
                    <Button size="small" variant="text" disabled={busy} onClick={() => onAssign(conflict)}>Not a duplicate</Button>
                  )}
                  {conflict.downloaded && conflict.videoId !== null && (
                    <Button size="small" variant="text" color="error" disabled={busy} onClick={() => onDelete(conflict)}>Delete this copy</Button>
                  )}
                </>
              ) : (
                <Button size="small" variant="outlined" disabled={busy} onClick={onRecheck}>Check again</Button>
              )}
            </Box>
          </li>
        ))}
      </ul>
    </Box>
  );
}

export default ConflictList;
