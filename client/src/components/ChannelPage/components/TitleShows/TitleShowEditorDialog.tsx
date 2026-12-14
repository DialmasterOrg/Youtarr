import React, { useId, useMemo, useRef, useState } from 'react';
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
import { InfoTooltip } from '../../../shared/InfoTooltip';
import { TitleShow, TitleShowDraft } from '../../../../types/titleShows';
import { ReorganizeChange } from '../../../../types/reorganize';
import { ReorganizeRequiredError } from '../../../shared/Reorganize/reorganizeErrors';
import { useTitleShowPreview } from '../../hooks/useTitleShowPreview';
import { ShowFolderTakenError } from '../../hooks/useTitleShows';
import PatternPlaceholderChips from './PatternPlaceholderChips';
import PatternReading from './PatternReading';
import PatternRow from './PatternRow';
import { seasonRowProblem } from './SeasonNamesEditor';
import SeriesSuggestionChips from './SeriesSuggestionChips';
import TitleShowMoreOptions from './TitleShowMoreOptions';
import TitleShowPreviewTabs from './TitleShowPreviewTabs';
import { usePatternInsert } from './usePatternInsert';
import { suggestionTitlesOf, useSeriesPick, useSeriesSuggestions } from './useSeriesSuggestions';
import { EMPTY_PATTERN, posterNeedsEpisode, TitleShowForm, useTitleShowForm } from './useTitleShowForm';

const PATTERNS_HEADING = 'Title patterns';
const PATTERNS_INFO = 'A pattern matches anywhere in a title, ignoring case. Start it with ^ to match only from the start of the title. '
  + '* stands for any text. Patterns are tried in order, and a show higher in the channel\'s list takes a title first.';
const ADD_PATTERN = 'Add another pattern';
const ADD_PATTERN_INFO = 'For a series whose titles are written in more than one way. Each pattern has its own Season and '
  + 'Episode settings, and they are tried in order. To add another show, save this one first.';
const SAVE_FAILED_MESSAGE = 'Failed to save the show';
const NEW_FOLDER_PLACEHOLDER = 'The channel\'s name, then the show\'s name';
const NEW_FOLDER_HELPER = 'Starts with the channel\'s name, so shows of two channels never share a folder.';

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

/** Open More options at the start: the form starts with exclude terms, season names or a poster choice. */
function hasMoreOptions(show: TitleShow | null, kept: TitleShowForm | null): boolean {
  if (kept) return Boolean(kept.excludeText.trim()) || kept.seasonRows.length > 0 || kept.poster.source !== 'first';
  return show !== null && (show.excludeTerms.length > 0 || Object.keys(show.seasonNames).length > 0
    || (show.poster?.source ?? 'first') !== 'first');
}

/** Add or edit a title show: name, folder name, patterns, exclude terms, season names, with a live preview. */
function TitleShowEditorDialog({
  open, token, channelId, channelName, tvFolder, show, drafts, initialForm = null, plexConnected = false, onClose, onSave, onReviewMove,
  onRestore,
}: TitleShowEditorDialogProps) {
  const {
    form, update, setPattern, reset, draft, previewDraft, valid, classifiable, problem, patternProblems, previewable,
  } = useTitleShowForm(open, show, initialForm);
  const problemId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  // Which button's save is running: its spinner shows there, and both wait.
  const [saving, setSaving] = useState<'save' | 'another' | null>(null);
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
    ? drafts.map((entry) => (entry.id === show.id ? previewDraft : entry))
    : [...drafts, previewDraft]), [drafts, previewDraft, show]);
  // A new show's series suggestions read the titles the other shows leave, until its own preview can say it;
  // the other shows' preview only while it is for them as they are (a show just saved took its titles).
  // Both ask for every unmatched title (not only the 500 listed), the show's own only while the suggestions
  // can show: the ask is part of a request that happens anyway, so it adds none.
  const seriesPick = useSeriesPick(form, update, setPattern);
  const others = useTitleShowPreview(channelId, token, drafts, { enabled: open && !show, suggestionTitles: !show });
  const { preview, loading, error, current } = useTitleShowPreview(channelId, token, previewShows, {
    enabled: open && classifiable, suggestionTitles: !show && seriesPick.untouched,
  });
  const titlesFrom = show ? null : (classifiable && preview) || (others.current ? others.preview : null);
  const titles = useMemo(() => (titlesFrom ? suggestionTitlesOf(titlesFrom.unmatched) : null), [titlesFrom]);
  const showNames = useMemo(() => drafts.map((entry) => entry.name), [drafts]);
  const series = useSeriesSuggestions(titles, showNames, seriesPick);
  const insertion = usePatternInsert(open, form.patterns, setPattern);
  // Reading lines come from the last preview, dimmed while the next is on its way, but none after a refusal
  // (the hook keeps its error until a preview succeeds) and none after a pattern was removed or moved
  // until a preview is current again: the old lines would sit under other patterns.
  const [reordered, setReordered] = useState(false);
  if (reordered && current) setReordered(false);
  const readingPreview = error || (reordered && !current) ? null : preview;
  const compiled = preview?.compiled.find((entry) => entry.key === showKey)?.patterns ?? [];
  // The server's own folder name for this draft (it replaces characters a folder can't hold, and gives a new
  // show without a typed name its default), else the typed one, else an existing show's stored one. A new
  // show's default comes only from a current preview: the naming rule is the server's.
  const previewFolder = current ? preview?.shows.find((entry) => entry.key === showKey)?.folderName : undefined;
  const typedFolder = form.folderName.trim();
  const folderName = previewFolder || typedFolder || show?.folderName || '';
  const folderPlaceholder = show ? show.folderName : previewFolder || NEW_FOLDER_PLACEHOLDER;

  const movePattern = (from: number, to: number) => {
    const patterns = [...form.patterns];
    const [moved] = patterns.splice(from, 1);
    patterns.splice(to, 0, moved);
    update({ patterns });
    insertion.moved(from, to);
    setReordered(true);
  };

  const removePattern = (position: number) => {
    update({ patterns: form.patterns.filter((_, i) => i !== position) });
    insertion.removed(position);
    setReordered(true);
  };

  // Save and add another keeps the editor open with an empty form for the next new show.
  const save = async (addAnother = false) => {
    setSaving(addAnother ? 'another' : 'save');
    setSaveError(null);
    setTaken(null);
    try {
      await onSave(draft);
      if (!addAnother) {
        onClose();
        return;
      }
      reset();
      insertion.reset();
      nameRef.current?.focus();
    } catch (err: unknown) {
      if (err instanceof ReorganizeRequiredError) onReviewMove(err.change, form);
      else if (err instanceof ShowFolderTakenError) setTaken(err);
      else setSaveError(err instanceof Error && err.message ? err.message : SAVE_FAILED_MESSAGE);
    } finally {
      setSaving(null);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle onClose={onClose}>{show ? `Edit ${show.name}` : 'Add a show'}</DialogTitle>
      <DialogContent>
        <Box className="flex flex-col gap-4 pt-2">
          {series.visible && <SeriesSuggestionChips suggestions={series.suggestions} cut={series.cut} onPick={series.pick} />}
          <Box className="flex flex-col gap-1">
            <Box className="flex flex-wrap gap-3">
              <TextField
                ref={nameRef} label="Show name" size="small" shrinkLabel className="min-w-[220px] flex-1" value={form.name}
                onChange={(event) => update({ name: event.target.value })}
              />
              <TextField
                label="Folder name" size="small" shrinkLabel className="min-w-[220px] flex-1" value={form.folderName}
                placeholder={folderPlaceholder} onChange={(event) => update({ folderName: event.target.value })}
              />
            </Box>
            {!show && !typedFolder && <Typography variant="caption" color="text.secondary">{NEW_FOLDER_HELPER}</Typography>}
            {folderName && (
              <Typography variant="caption" color="text.secondary">{`Episodes are saved in __${tvFolder}/${folderName}/.`}</Typography>
            )}
          </Box>

          <Box className="flex flex-col gap-2">
            <Box className="flex items-center">
              <Typography variant="body2" className="font-semibold">{PATTERNS_HEADING}</Typography>
              <InfoTooltip text={PATTERNS_INFO} label={`About ${PATTERNS_HEADING}`} />
            </Box>
            <PatternPlaceholderChips onInsert={insertion.insert} />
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
                onRemove={() => removePattern(position)}
                onMove={(to) => movePattern(position, to)}
                problem={patternProblems[position]}
                reading={(
                  <PatternReading preview={readingPreview} current={current} showKey={showKey} index={position} empty={!pattern.text.trim()} />
                )}
                inputRef={insertion.inputRef(position)}
                onFocus={insertion.onFocus(position)}
              />
            ))}
            <Box className="flex items-center">
              <Button variant="text" size="small" startIcon={<Add size={16} />} onClick={() => update({ patterns: [...form.patterns, { ...EMPTY_PATTERN }] })}>
                {ADD_PATTERN}
              </Button>
              <InfoTooltip text={ADD_PATTERN_INFO} label={`About ${ADD_PATTERN}`} />
            </Box>
          </Box>

          <TitleShowMoreOptions
            excludeText={form.excludeText}
            onExcludeChange={(excludeText) => update({ excludeText })}
            seasonRows={form.seasonRows}
            onSeasonRowsChange={(seasonRows) => update({ seasonRows })}
            poster={form.poster}
            onPosterChange={(poster) => update({ poster })}
            preview={preview}
            showKey={showKey}
            defaultOpen={hasMoreOptions(show, initialForm)}
            forceOpen={form.seasonRows.some((row) => seasonRowProblem(row, form.seasonRows)) || posterNeedsEpisode(form.poster)}
            plexConnected={plexConnected}
          />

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
            {classifiable && <TitleShowPreviewTabs preview={preview} showKey={showKey} loading={loading} error={error} channelName={channelName} />}
            {!previewable && <Typography variant="body2" color="text.secondary">Name the show and write a pattern to preview it.</Typography>}
          </Box>
        </Box>
      </DialogContent>
      <DialogActions className="flex-wrap">
        {problem && <Typography id={problemId} variant="caption" color="text.secondary" className="mr-auto">{problem}</Typography>}
        <Button variant="outlined" onClick={onClose}>Cancel</Button>
        {!show && (
          <Button
            variant="outlined"
            aria-describedby={problem ? problemId : undefined}
            disabled={!valid || saving !== null}
            startIcon={saving === 'another' ? <CircularProgress size={14} /> : undefined}
            onClick={() => { void save(true); }}
          >
            Save and add another
          </Button>
        )}
        <Button
          variant="contained"
          aria-describedby={problem ? problemId : undefined}
          disabled={!valid || saving !== null}
          startIcon={saving === 'save' ? <CircularProgress size={14} /> : undefined}
          onClick={() => { void save(); }}
        >
          Save show
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export default TitleShowEditorDialog;
