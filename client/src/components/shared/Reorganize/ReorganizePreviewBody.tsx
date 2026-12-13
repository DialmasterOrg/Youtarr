import React from 'react';
import { Chip, CircularProgress, Typography } from '../../ui';
import type {
  ChannelReorganizePreview, MainFolderPlan, MainFolderReorganizePreview, ReorganizePreview, TitleShowsReorganizePreview,
} from '../../../types/reorganize';
import type { LibraryCheckResponse } from '../../../types/libraryCheck';
import { useLibraryCheck } from '../../../hooks/useLibraryCheck';
import { reportFor } from '../../../utils/libraryAttention';
import { folderKey } from '../../../utils/libraryLayouts';
import { LibraryCheckNotes } from '../LibraryCheck/LibraryCheckNotes';
import { MainFolderReviewSteps } from './MainFolderReviewSteps';
import { CHECKING_SERVERS_LINE } from './mainFolderText';
import {
  DOWNLOADS_WAIT, NO_UNDO, NOTHING_TO_CHANGE_ON_SERVERS, STEPS_AFTER_MOVE, STEPS_HEADING, cannotMoveHeading, channelLines,
  mainFolderLines, moreLine, problemLine, staysLine, staysNote, titleShowLines, watchStateLines,
} from './reorganizeText';

const SHOWN_ITEMS = 20;
const CHECK_FAILED_PREFIX = "Couldn't check your media servers:";

export interface ReorganizePreviewBodyProps {
  preview: ReorganizePreview;
  token: string | null;
}

const Line = ({ text, muted = false }: { text: string; muted?: boolean }) => (
  <Typography variant="body2" color={muted ? 'text.secondary' : undefined}>{text}</Typography>
);

// The library folders the check covers: where a channel's videos go, or for a main folder move every folder (null).
// Its Videos folder name only matters when it names an existing folder (one with its own library), and a check of
// every folder answers for any name at once, so typing a name never asks the media servers again.
function checkedFolders(preview: ReorganizePreview): string[] | null {
  return preview.kind === 'mainFolder' ? null : [preview.channel.to.libraryFolder];
}

const destinationOf = (preview: ReorganizePreview): string => (
  preview.kind === 'mainFolder' ? preview.mainFolder.target : preview.channel.to.libraryFolder
);

// The steps read only the folders the move fills (the main folder, the target, the joined folders), as when the check
// asked for those alone: an untouched folder's own library must not make a server's setup read "a library per folder".
function moveFoldersOnly(data: LibraryCheckResponse | null, plan: MainFolderPlan): LibraryCheckResponse | null {
  if (!data) return null;
  const keys = new Set(['', plan.target, ...plan.joins.map((join) => join.destination)].map(folderKey));
  return { ...data, folders: data.folders.filter((report) => keys.has(folderKey(report.name))) };
}

/** A channel's switch or a change to its shows: the lines, what cannot move, then the moves themselves. */
function ChannelSummary({ preview, lines }: { preview: ChannelReorganizePreview | TitleShowsReorganizePreview; lines: string[] }) {
  const shown = preview.items.slice(0, SHOWN_ITEMS);
  const moreItems = preview.items.length - shown.length + preview.itemsMore;
  return (
    <>
      <div className="flex flex-col gap-1">
        {lines.map((line, index) => <Line key={`${index}-${line}`} text={line} muted={index > 0} />)}
      </div>
      {preview.problems.length > 0 && (
        <div className="flex flex-col gap-0.5">
          <Typography variant="body2" className="font-semibold">{cannotMoveHeading(preview.totals.problems)}</Typography>
          {preview.problems.map((problem, index) => <Line key={`${problem.youtubeId}-${index}`} text={problemLine(problem)} muted />)}
          {preview.problemsMore > 0 && <Line text={moreLine(preview.problemsMore)} muted />}
        </div>
      )}
      {shown.length > 0 && (
        <div>
          <ul aria-label="Videos that move" className="m-0 max-h-[320px] list-none divide-y divide-border overflow-auto p-0">
            {shown.map((item) => (
              <li key={item.youtubeId} className="flex flex-col gap-0.5 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Typography variant="body2" className="break-words font-medium">{item.title || item.youtubeId}</Typography>
                  {item.episode && <Chip label={item.episode} size="small" variant="outlined" />}
                </div>
                <Typography variant="caption" color="text.secondary" className="break-all">{`From: ${item.from ?? ''}`}</Typography>
                <Typography variant="caption" color="text.secondary" className="break-all">{`To: ${item.to ?? ''}`}</Typography>
              </li>
            ))}
          </ul>
          {moreItems > 0 && <Line text={moreLine(moreItems)} muted />}
        </div>
      )}
    </>
  );
}

// The servers whose check shows a library on the downloads folder itself; null when no check answered or no server is known.
function wholeFolderServerNames(data: LibraryCheckResponse | null): string[] | null {
  if (!data || data.servers.length === 0) return null;
  const reports = reportFor(data, '')?.servers ?? [];
  return data.servers
    .filter((server) => reports.some((report) => report.serverType === server.serverType
      && report.libraries.some((library) => library.relation === 'exact')))
    .map((server) => server.name);
}

function MainFolderSummary({ preview, serverNames }: { preview: MainFolderReorganizePreview; serverNames: string[] | null }) {
  const { stays, staysMore } = preview.mainFolder;
  return (
    <>
      <div className="flex flex-col gap-1">
        {mainFolderLines(preview).map((line, index) => <Line key={line} text={line} muted={index > 0} />)}
      </div>
      {stays.length > 0 && (
        <div className="flex flex-col gap-0.5">
          <Line text={staysLine(stays, staysMore)} />
          <Line text={staysNote(serverNames)} muted />
        </div>
      )}
    </>
  );
}

/** The review of a move: what moves where, what cannot, watch state, and the steps left for the user afterwards. */
function ReorganizePreviewBody({ preview, token }: ReorganizePreviewBodyProps) {
  // Only the main folder move without a TV shows folder: a library on the whole downloads folder keeps showing the
  // videos, so no library is narrowed or added and no media server needs asking.
  const onlyVideos = preview.kind === 'mainFolder' && !preview.mainFolder.tvFolder;
  const check = useLibraryCheck(token, onlyVideos ? { folders: [], enabled: false } : { folders: checkedFolders(preview) });
  const data = check.data;
  const destination = reportFor(data, destinationOf(preview));
  const mainFolder = preview.kind === 'mainFolder';
  const hasSteps = mainFolder || check.loading || Boolean(check.error) || Boolean(destination && destination.servers.length > 0);
  const noServerToAsk = data ? data.servers.length === 0 : Boolean(check.error);
  return (
    <div className="flex flex-col gap-3">
      {preview.kind === 'mainFolder' && (
        // Without a library to narrow, the stays note keeps to its first sentence.
        <MainFolderSummary preview={preview} serverNames={onlyVideos ? [] : wholeFolderServerNames(data)} />
      )}
      {preview.kind === 'channel' && <ChannelSummary preview={preview} lines={channelLines(preview)} />}
      {preview.kind === 'titleShows' && <ChannelSummary preview={preview} lines={titleShowLines(preview)} />}
      {preview.watchState.length > 0 && (
        <div className="flex flex-col gap-0.5">{watchStateLines(preview).map((line) => <Line key={line} text={line} />)}</div>
      )}
      <div className="flex flex-col gap-0.5">
        <Line text={DOWNLOADS_WAIT} muted />
        <Line text={NO_UNDO} muted />
      </div>
      {hasSteps && (
        <section className="flex flex-col gap-2 rounded-[var(--radius-ui)] bg-muted p-3">
          <Typography variant="body2" component="h3" className="font-semibold">{STEPS_HEADING}</Typography>
          {onlyVideos ? <Line text={NOTHING_TO_CHANGE_ON_SERVERS} muted /> : (
            <>
              {mainFolder && <Line text={STEPS_AFTER_MOVE} muted />}
              {check.loading && !data && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground"><CircularProgress size={16} /><span>{CHECKING_SERVERS_LINE}</span></div>
              )}
              {check.error && <Typography variant="body2" color="error">{`${CHECK_FAILED_PREFIX} ${check.error}`}</Typography>}
              {data && destination && <LibraryCheckNotes folder={destination} servers={data.servers} />}
              {preview.kind === 'mainFolder' && (data || check.error) && (
                <MainFolderReviewSteps token={token} plan={preview.mainFolder} videosFolders={preview.videosFolders}
                  check={moveFoldersOnly(data, preview.mainFolder)} noServerToAsk={noServerToAsk} />
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}

export default ReorganizePreviewBody;
