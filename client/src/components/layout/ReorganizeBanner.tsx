import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Alert, Button, Typography } from '../ui';
import { useReorganizeProgress } from '../shared/Reorganize/hooks/useReorganizeProgress';
import ReorganizeDialog from '../shared/Reorganize/ReorganizeDialog';
import { bannerMovingLine, notMovedLine } from '../shared/Reorganize/reorganizeText';
import { CONFIG_PATCHED_EVENT, ConfigPatch } from '../../hooks/useConfig';
import type { ReorganizeProgressMessage } from '../../types/reorganize';
import { describeRequestError } from '../../utils/requestError';

interface ReorganizeBannerProps {
  token: string | null;
}

interface ServerConfig {
  defaultSubfolder?: string;
  libraryFolders?: { hasTvFolders?: boolean };
}

// A main folder move switches the default folder and may create the TV shows folder on the server:
// every open copy of the config takes the server's values, so the next Settings save does not undo them.
async function reloadMovedSettings(token: string): Promise<void> {
  try {
    const { data } = await axios.get<ServerConfig>('/getconfig', { headers: { 'x-access-token': token } });
    const patch: ConfigPatch = { libraryFolders: { hasTvFolders: Boolean(data.libraryFolders?.hasTvFolders) } };
    if (typeof data.defaultSubfolder === 'string') patch.defaultSubfolder = data.defaultSubfolder;
    window.dispatchEvent(new CustomEvent(CONFIG_PATCHED_EVENT, { detail: patch }));
  } catch (err: unknown) {
    console.warn('Could not reload the settings after the main folder move:', describeRequestError(err));
  }
}

/**
 * App-wide notice while a move runs (downloads wait for it, which would
 * otherwise look like a stall), and after a move that left videos behind
 * until it is closed. It only listens to progress messages; View opens the
 * move. A main folder move's final message also reloads the settings it changed.
 */
export const ReorganizeBanner: React.FC<ReorganizeBannerProps> = ({ token }) => {
  const message = useReorganizeProgress();
  // A run's final message comes again once its scans are stored; a run closed here stays closed.
  const [closedRunId, setClosedRunId] = useState<number | null>(null);
  const [viewRunId, setViewRunId] = useState<number | null>(null);
  // Each final message is handled once: it comes twice per move, so a move's end reloads at most twice.
  const handledMessage = useRef<ReorganizeProgressMessage | null>(null);

  useEffect(() => {
    if (!message || !token || message === handledMessage.current) return;
    handledMessage.current = message;
    if (message.kind === 'mainFolder' && message.status !== 'running') void reloadMovedSettings(token);
  }, [message, token]);

  const running = message?.status === 'running';
  const unmoved = Boolean(message && (message.status === 'partial' || message.status === 'failed') && message.failed > 0);
  const shown = message && (running || unmoved) && closedRunId !== message.runId ? message : null;

  return (
    <>
      {shown && (
        <Alert
          severity={running ? 'info' : 'warning'}
          className="mb-4"
          onClose={running ? undefined : () => setClosedRunId(shown.runId)}
          action={<Button size="small" variant="text" onClick={() => setViewRunId(shown.runId)}>View</Button>}
        >
          <Typography variant="body2">{running ? bannerMovingLine(shown) : notMovedLine(shown.failed, shown.kind)}</Typography>
        </Alert>
      )}
      {viewRunId !== null && (
        <ReorganizeDialog open token={token} change={null} initialRunId={viewRunId} onClose={() => setViewRunId(null)} />
      )}
    </>
  );
};

export default ReorganizeBanner;
