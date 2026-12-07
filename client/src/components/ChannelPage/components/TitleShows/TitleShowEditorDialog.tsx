import React, { useId, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
  Typography,
} from '../../../ui';
import { Add } from '../../../../lib/icons';
import { TitleShow, TitleShowDraft } from '../../../../types/titleShows';
import { ReorganizeChange } from '../../../../types/reorganize';
import { ReorganizeRequiredError } from '../../../shared/Reorganize/reorganizeErrors';
import { useTitleShowPreview } from '../../hooks/useTitleShowPreview';
import { ShowFolderTakenError } from '../../hooks/useTitleShows';
import PatternRow from './PatternRow';
import SeasonNamesEditor from './SeasonNamesEditor';
import TitleShowPreviewTabs from './TitleShowPreviewTabs';
import { EMPTY_PATTERN, TitleShowForm, useTitleShowForm } from './useTitleShowForm';

const SYNTAX_HELP = 'Placeholders: {season}, {episode}, {title} (the episode title), {episode_end} and {part} (recognized, '
  + 'not placed yet). * matches any text, a space any spaces, letters ignore case; start with ^ to match from the start of the title.';
const EXCLUDE_HELP = 'One per line. A title containing any of them never joins this show (another show can still take it).';
const SAVE_FAILED_MESSAGE = 'Failed to save the show';

export interface TitleShowEditorDialogProps {
  open: boolean;
  token: string | null;
  channelId: string;
  /** For the channel's own show, where a downloaded duplicate is kept */
  channelName: string;
  /** The channel's TV shows folder, which the show lives in */
  tvFolder: string;
  /** The show being edited, or null for a new one */
  show: TitleShow | null;
  /** The channel's active shows as drafts, in order (the edited one included) */
  drafts: TitleShowDraft[];
  /** Start from this form as typed (a save whose move review was cancelled) instead of the stored show */
  initialForm?: TitleShowForm | null;
  /** Plex is connected: the season names say how Plex shows them */
  plexConnected?: boolean;
  onClose: () => void;
  /** Save the show; rejects like useTitleShows' changes */
  onSave: (draft: TitleShowDraft) => Promise<void>;
  /** The save moves downloaded videos: review this change instead (the form as typed, to come back to) */
  onReviewMove: (change: ReorganizeChange, form: TitleShowForm) => void;
  /** Restore a removed show that used the folder */
  onRestore?: (showId: number) => Promise<void>;
}

/** Add or edit a title show: name, folder name, patterns, exclude terms, season names, with a live preview. */
function TitleShowEditorDialog({
  open, token, channelId, channelName, tvFolder, show, drafts, initialForm = null, plexConnected = false, onClose, onSave, onReviewMove,
  onRestore,
}: TitleShowEditorDialogProps) {
  const { form, update, setPattern, draft, valid, problem, previewable } = useTitleShowForm(open, show, initialForm);
  const problemId = useId();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [taken, setTaken] = useState<ShowFolderTakenError | null>(null);

  // Reset while rendering, not in an effect, each time the editor opens: the last show's refusal (and a
  // taken folder's suggestion, which would fill this form with another show's folder) must not show for a render.
  const [openedFor, setOpenedFor] = useState(open);
  if (openedFor !== open) {
    setOpenedFor(open);
    if (open) {
      setSaveError(null);
      setTaken(null);
    }
  }

  // The channel's whole set of shows with this one in place, as the server classifies them.
  const index = show ? drafts.findIndex((entry) => entry.id === show.id) : drafts.length;
  const showKey = show ? `title:${show.id}` : `new:${index}`;
  const previewShows = useMemo(() => (show
    ? drafts.map((entry) => (entry.id === show.id ? draft : entry))
    : [...drafts, draft]), [drafts, draft, show]);
  const { preview, loading, error, current } = useTitleShowPreview(channelId, token, previewShows, { enabled: open && valid });
  const compiled = preview?.compiled.find((entry) => entry.key === showKey)?.patterns ?? [];
  // The server's own folder name for this draft (it replaces characters a folder can't hold), else the typed one.
  const previewFolder = current ? preview?.shows.find((entry) => entry.key === showKey)?.folderName : undefined;
  const folderName = previewFolder || form.folderName.trim() || form.name.trim();

  const movePattern = (from: number, to: number) => {
    const patterns = [...form.patterns];
    const [moved] = patterns.splice(from, 1);
    patterns.splice(to, 0, moved);
    update({ patterns });
  };

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    setTaken(null);
    try {
      await onSave(draft);
      onClose();
    } catch (err: unknown) {
      if (err instanceof ReorganizeRequiredError) onReviewMove(err.change, form);
      else if (err instanceof ShowFolderTakenError) setTaken(err);
      else setSaveError(err instanceof Error && err.message ? err.message : SAVE_FAILED_MESSAGE);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle onClose={onClose}>{show ? `Edit ${show.name}` : 'Add a show'}</DialogTitle>
      <DialogContent>
        <Box className="flex flex-col gap-4 pt-2">
          <Box className="flex flex-col gap-1">
            <Box className="flex flex-wrap gap-3">
              <TextField
                label="Show name" size="small" className="min-w-[220px] flex-1" value={form.name}
                onChange={(event) => update({ name: event.target.value })}
              />
              <TextField
                label="Folder name" size="small" className="min-w-[220px] flex-1" value={form.folderName}
                placeholder="Same as the name" onChange={(event) => update({ folderName: event.target.value })}
              />
            </Box>
            {folderName && (
              <Typography variant="caption" color="text.secondary">{`Episodes are saved in __${tvFolder}/${folderName}/.`}</Typography>
            )}
          </Box>

          <Box className="flex flex-col gap-2">
            <Typography variant="body2" className="font-semibold">Title patterns</Typography>
            <Typography variant="caption" color="text.secondary">{SYNTAX_HELP}</Typography>
            {form.patterns.map((pattern, position) => (
              <PatternRow
                // Patterns have no identity beyond their position while being edited.
                // eslint-disable-next-line react/no-array-index-key
                key={position}
                index={position}
                count={form.patterns.length}
                pattern={pattern}
                compiledRegex={current ? compiled[position] ?? null : null}
                missingNameOrPattern={!previewable}
                onChange={(next) => setPattern(position, next)}
                onRemove={() => update({ patterns: form.patterns.filter((_, i) => i !== position) })}
                onMove={(to) => movePattern(position, to)}
              />
            ))}
            <Box>
              <Button variant="text" size="small" startIcon={<Add size={16} />} onClick={() => update({ patterns: [...form.patterns, { ...EMPTY_PATTERN }] })}>
                Add a pattern
              </Button>
            </Box>
          </Box>

          <Box className="flex flex-wrap gap-4">
            <Box className="min-w-[260px] flex-1">
              <TextField
                label="Exclude titles containing" multiline rows={3} size="small" fullWidth value={form.excludeText}
                helperText={EXCLUDE_HELP} onChange={(event) => update({ excludeText: event.target.value })}
              />
            </Box>
            <Box className="min-w-[260px] flex-1">
              <SeasonNamesEditor rows={form.seasonRows} onChange={(seasonRows) => update({ seasonRows })} showPlexHint={plexConnected} />
            </Box>
          </Box>

          {saveError && <Alert severity="error">{saveError}</Alert>}
          {taken && (
            <Alert severity="warning">
              <Typography variant="body2">{taken.message}</Typography>
              <Box className="mt-2 flex flex-wrap gap-2">
                {taken.suggestion && (
                  <Button size="small" variant="outlined" onClick={() => { update({ folderName: taken.suggestion || '' }); setTaken(null); }}>
                    {`Use "${taken.suggestion}"`}
                  </Button>
                )}
                {taken.retiredShowId !== null && onRestore && (
                  <Button size="small" variant="outlined" onClick={() => { void onRestore(taken.retiredShowId as number); onClose(); }}>
                    Restore the removed show
                  </Button>
                )}
              </Box>
            </Alert>
          )}

          <Box className="flex flex-col gap-2">
            <Typography variant="body2" className="font-semibold">Preview</Typography>
            {valid && <TitleShowPreviewTabs preview={preview} showKey={showKey} loading={loading} error={error} channelName={channelName} />}
            {!previewable && <Typography variant="body2" color="text.secondary">Name the show and write a pattern to preview it.</Typography>}
          </Box>
        </Box>
      </DialogContent>
      <DialogActions>
        {problem && <Typography id={problemId} variant="caption" color="text.secondary" className="mr-auto">{problem}</Typography>}
        <Button variant="outlined" onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          aria-describedby={problem ? problemId : undefined}
          disabled={!valid || saving}
          startIcon={saving ? <CircularProgress size={14} /> : undefined}
          onClick={() => { void save(); }}
        >
          Save show
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export default TitleShowEditorDialog;
