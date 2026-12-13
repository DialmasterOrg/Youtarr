import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, FormControlLabel, Switch, Typography } from '../../../ui';
import { Add } from '../../../../lib/icons';
import { TitleShow, TitleShowConflict, TitleShowDraft } from '../../../../types/titleShows';
import { ChannelTvState } from '../../../../types/tvShows';
import { ReorganizeChange } from '../../../../types/reorganize';
import { ReorganizeRequiredError } from '../../../shared/Reorganize/reorganizeErrors';
import DeleteVideosDialog from '../../../shared/DeleteVideosDialog';
import { useVideoDeletion } from '../../../shared/useVideoDeletion';
import { useTitleShows } from '../../hooks/useTitleShows';
import TitleShowList, { countsText } from './TitleShowList';
import ConflictList from './ConflictList';
import TitleShowEditorDialog from './TitleShowEditorDialog';
import type { TitleShowForm } from './useTitleShowForm';

const HEADING = 'Shows in this channel';
const intro = (channelName: string): string => 'Series inside this channel, built from video titles such as '
  + `"Hermitcraft 10: Episode 43". The first show whose pattern matches a title takes the video; every other video stays in ${channelName}'s own show.`;
const SHOW_ONLY_NOTE = 'Channel downloads skip videos no show takes. Download All queues only show episodes.';
const NEEDS_TV_LINE = 'Shows need this channel to be a TV show. Switch it to TV show above first.';
const RESTING_LINE = 'This channel\'s shows rest while it is saved as Videos. They and their episode numbers are kept, '
  + 'and apply again when you switch it back to TV show.';
const CHANGE_FAILED_MESSAGE = 'The change could not be saved';
const DELETE_FAILED_MESSAGE = 'Failed to delete the copy';

/** A stored show as the draft that saves it unchanged (an answer without a poster sends none: the server keeps it). */
export function titleShowToDraft(show: TitleShow): TitleShowDraft {
  return {
    id: show.id,
    name: show.name,
    folderName: show.folderName,
    excludeTerms: show.excludeTerms,
    seasonNames: show.seasonNames,
    patterns: show.patterns.map(({ text, kind, seasonSource, seasonFixed, episodeSource }) => ({
      text, kind, seasonSource, seasonFixed, episodeSource,
    })),
    ...(show.poster ? { poster: { source: show.poster.source, youtubeId: show.poster.youtubeId } } : {}),
  };
}

/** What the episode assignment of a duplicate gets from the section. */
export interface AssignDialogRender {
  conflict: TitleShowConflict;
  onClose: () => void;
  /** The assignment was saved: the shows are read again */
  onSaved: () => void;
}

interface TitleShowsSectionProps {
  token: string | null;
  channelId: string;
  channelName: string;
  /** The TV Show section's channel state; nothing shows until it is known */
  tv: ChannelTvState | null;
  disabled?: boolean;
  /** Plex is connected: the editor says how Plex shows season names */
  plexConnected?: boolean;
  /**
   * A change moves downloaded videos: the settings dialog reviews this change. Only an editor save passes
   * onCancelled, to call when that review closes without a move having started: the editor reopens as typed.
   */
  onReviewMove: (change: ReorganizeChange, review?: { onCancelled: () => void }) => void;
  /** A change was saved without a move */
  onChanged?: () => void;
  /** The episode assignment dialog for "Not a duplicate"; without it the button is not offered */
  renderAssignDialog?: (assign: AssignDialogRender) => React.ReactNode;
}

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <Box className="flex flex-col gap-1">
      <Typography variant="subtitle2" className="font-semibold">{HEADING}</Typography>
      <Typography variant="caption" color="text.secondary">{children}</Typography>
    </Box>
  );
}

/** Channel Settings > TV Show: the channel's title shows, their duplicates, and the show-only download switch. */
function TitleShowsSection({
  token, channelId, channelName, tv, disabled = false, plexConnected = false, onReviewMove, onChanged, renderAssignDialog,
}: TitleShowsSectionProps) {
  const titleShows = useTitleShows(channelId, token, true);
  const { deleteVideos } = useVideoDeletion();
  const [editing, setEditing] = useState<TitleShow | 'new' | null>(null);
  // The form the editor opens with instead of the stored show: an editor save whose move review was cancelled.
  const [startForm, setStartForm] = useState<TitleShowForm | null>(null);
  const [assigning, setAssigning] = useState<TitleShowConflict | null>(null);
  const [deleting, setDeleting] = useState<TitleShowConflict | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // A switch between Videos and TV show closes whatever was open, in render so no stale action
  // is usable for even one render (the inline remove confirmation unmounts with the TV block).
  const layout = tv?.layout ?? null;
  const [shownLayout, setShownLayout] = useState(layout);
  if (shownLayout !== layout) {
    setShownLayout(layout);
    setEditing(null);
    setStartForm(null);
    setAssigning(null);
    setDeleting(null);
    setActionError(null);
  }

  // A change of the channel's layout or TV shows folder (a direct switch, with no move to report it)
  // changes the shows: the server may have given one another folder name. The TV state's first
  // arrival is not a change: the hook already loads once.
  const tvKey = tv ? `${tv.layout}|${tv.libraryFolder}` : null;
  const loadedTvKey = useRef<string | null>(null);
  const { refetch } = titleShows;
  useEffect(() => {
    if (tvKey === null || loadedTvKey.current === tvKey) return;
    const firstState = loadedTvKey.current === null;
    loadedTvKey.current = tvKey;
    if (!firstState) void refetch();
  }, [tvKey, refetch]);

  // A draft kept for a move review is dropped when the channel or its layout changes, or the section goes away.
  const draftGeneration = useRef(0);
  useEffect(() => () => { draftGeneration.current += 1; }, [channelId, layout]);

  const data = titleShows.data;
  const active = useMemo(() => (data ? data.shows.filter((show) => !show.retired) : []), [data]);
  const retired = useMemo(() => (data ? data.shows.filter((show) => show.retired) : []), [data]);
  const drafts = useMemo(() => active.map(titleShowToDraft), [active]);

  // A change that moves downloaded videos hands its review to the settings dialog instead.
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      onChanged?.();
    } catch (err: unknown) {
      if (err instanceof ReorganizeRequiredError) onReviewMove(err.change);
      else setActionError(err instanceof Error && err.message ? err.message : CHANGE_FAILED_MESSAGE);
    } finally {
      setBusy(false);
    }
  };

  const openEditor = (show: TitleShow | 'new' | null, form: TitleShowForm | null = null) => {
    setStartForm(form);
    setEditing(show);
  };

  // The editor's save needs a move: the settings dialog reviews it, and a review closed without a move
  // reopens the editor with the form as typed.
  const reviewEditorSave = (change: ReorganizeChange, form: TitleShowForm) => {
    const show = editing;
    const generation = draftGeneration.current;
    openEditor(null);
    onReviewMove(change, {
      onCancelled: () => {
        if (draftGeneration.current === generation) openEditor(show, form);
      },
    });
  };

  const saveFromEditor = async (draft: TitleShowDraft) => {
    await (draft.id ? titleShows.updateShow(draft.id, draft) : titleShows.createShow(draft));
    onChanged?.();
  };

  const moveShow = (from: number, to: number) => {
    const ids = active.map((show) => show.id);
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved);
    void run(() => titleShows.reorderShows(ids));
  };

  const confirmDelete = async () => {
    const conflict = deleting;
    setDeleting(null);
    if (!conflict || conflict.videoId === null) return;
    const videoId = conflict.videoId;
    await run(async () => {
      const result = await deleteVideos([videoId], token);
      if (!result.success) throw new Error(result.failed[0]?.error || DELETE_FAILED_MESSAGE);
      await titleShows.refetch();
    });
  };

  if (!tv) return null;
  if (!data) {
    if (titleShows.error) return <Alert severity="error">{titleShows.error}</Alert>;
    return <Box className="flex justify-center py-6"><CircularProgress /></Box>;
  }

  // A channel saved as Videos: its shows rest and nothing about them can change (P1, P2).
  if (tv.layout !== 'tv') {
    if (active.length === 0) return <Heading>{NEEDS_TV_LINE}</Heading>;
    return (
      <Box className="flex flex-col gap-3">
        <Heading>{RESTING_LINE}</Heading>
        <ul aria-label="Shows" className="flex flex-col gap-2">
          {active.map((show) => (
            <li key={show.id} className="flex flex-col gap-1 rounded-[var(--radius-ui)] border border-border p-3">
              <Typography variant="body2" className="font-semibold break-words">{show.name}</Typography>
              {show.counts && <Typography variant="caption" color="text.secondary">{countsText(show)}</Typography>}
            </li>
          ))}
        </ul>
      </Box>
    );
  }

  const tvFolder = tv.show?.libraryFolder ?? tv.libraryFolder;
  const locked = disabled || busy;

  return (
    <Box className="flex flex-col gap-3">
      <Heading>{intro(channelName)}</Heading>
      <TitleShowList
        shows={active}
        retired={retired}
        busy={locked}
        tvFolder={tvFolder}
        channelName={channelName}
        onEdit={(show) => openEditor(show)}
        onRemove={(show) => { void run(() => titleShows.retireShow(show.id)); }}
        onRestore={(show) => { void run(() => titleShows.restoreShow(show.id)); }}
        onMove={moveShow}
      />
      <Box>
        <Button variant="outlined" size="small" startIcon={<Add size={16} />} disabled={locked} onClick={() => openEditor('new')}>
          Add show
        </Button>
      </Box>
      {actionError && <Alert severity="error" onClose={() => setActionError(null)}>{actionError}</Alert>}
      <Box className="flex flex-col gap-1">
        <FormControlLabel
          control={(
            <Switch
              checked={data.showOnlyDownloads}
              disabled={locked || active.length === 0}
              onChange={(event) => { void run(() => titleShows.setShowOnly(event.target.checked)); }}
            />
          )}
          label="Only download videos that belong to a show"
        />
        <Typography variant="caption" color="text.secondary">{SHOW_ONLY_NOTE}</Typography>
      </Box>
      <ConflictList
        conflicts={data.conflicts}
        busy={locked}
        channelName={channelName}
        onUseCopy={(conflict) => { void run(() => titleShows.takeDuplicateCopy(conflict.youtubeId)); }}
        onAssign={renderAssignDialog ? setAssigning : undefined}
        onDelete={setDeleting}
        onRecheck={() => { void run(() => titleShows.recheck()); }}
      />

      <TitleShowEditorDialog
        open={editing !== null}
        token={token}
        channelId={channelId}
        channelName={channelName}
        tvFolder={tvFolder}
        show={editing === 'new' ? null : editing}
        drafts={drafts}
        initialForm={startForm}
        plexConnected={plexConnected}
        onClose={() => openEditor(null)}
        onSave={saveFromEditor}
        onReviewMove={reviewEditorSave}
        onRestore={(showId) => run(() => titleShows.restoreShow(showId))}
      />
      {assigning && renderAssignDialog?.({
        conflict: assigning,
        onClose: () => setAssigning(null),
        onSaved: () => { void titleShows.refetch(); onChanged?.(); },
      })}
      <DeleteVideosDialog open={deleting !== null} onClose={() => setDeleting(null)} onConfirm={() => { void confirmDelete(); }} videoCount={1} />
    </Box>
  );
}

export default TitleShowsSection;
