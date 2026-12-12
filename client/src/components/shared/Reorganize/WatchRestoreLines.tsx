import React from 'react';
import { Typography } from '../../ui';
import type { WatchRestoreProgress } from '../../../types/reorganize';
import { watchRestoreLine } from './reorganizeText';

export interface WatchRestoreLinesProps {
  watchState: WatchRestoreProgress[];
}

/** Where each server's watch state restores stand after a move. */
function WatchRestoreLines({ watchState }: WatchRestoreLinesProps) {
  const entries = watchState.filter((entry) => entry.held > 0);
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-col gap-0.5">
      {entries.map((entry) => (
        <Typography key={entry.serverType} variant="body2" color="text.secondary">{watchRestoreLine(entry)}</Typography>
      ))}
    </div>
  );
}

export default WatchRestoreLines;
