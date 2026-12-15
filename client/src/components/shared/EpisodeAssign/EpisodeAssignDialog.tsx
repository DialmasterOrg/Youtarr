import React, { useEffect, useId, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  TextField,
  Typography,
} from '../../ui';
import type { EpisodeAssignment, VideoEpisode } from '../../../types/titleShows';
import type { ReorganizeChange } from '../../../types/reorganize';
import { ReorganizeRequiredError } from '../Reorganize/reorganizeErrors';
import ReorganizeDialog from '../Reorganize/ReorganizeDialog';
import { useVideoEpisode, UseVideoEpisodeResult } from './useVideoEpisode';
import { isAssignableSeason, MAX_YEAR_SEASON, SEASON_RANGE_TEXT } from '../../../utils/seasonNumbers';

const NO_SHOWS_NOTE = 'This video\'s channel has no shows. Add a show in Channel Settings > TV Show first.';
const MANUAL_NOTE = 'A number you assign stays until you change it: new titles and show edits never move it.';
const SAVE_FAILED_MESSAGE = 'Failed to save the episode';
const FIRST_SEASON = '1';

export interface EpisodeAssignDialogProps {
  open: boolean;
  token: string | null;
  youtubeId: string | null;
  videoTitle?: string | null;
  onClose: () => void;
  /** The assignment was saved; with a move, called when the move starts and again when it ends */
  onSaved?: () => void;
  /** The video's episode as the caller already loads it: the dialog then sends no request of its own */
  videoEpisode?: UseVideoEpisodeResult;
  /**
   * A caller that owns the move review (Channel Settings): a save that moves files hands its change there
   * and closes this dialog, so two reviews are never open at once. Without it the dialog opens its own review.
   */
  onReviewMove?: (change: ReorganizeChange) => void;
}

function describeCurrent(classification: VideoEpisode['classification']): string {
  if (!classification) return 'Now: not in a show.';
  if (classification.notAnEpisode) return 'Now: not an episode.';
  if (classification.status === 'duplicate') return `Now: a duplicate in ${classification.showName}.`;
  if (classification.status === 'pending_number') return `Now: in ${classification.showName}, numbered when it downloads.`;
  if (classification.status === 'unsupported') return `Now: matched ${classification.showName}, but not supported yet.`;
  if (!classification.code) return `Now: in ${classification.showName}.`;
  return `Now: ${classification.code} of ${classification.showName}.`;
}

function toNumber(text: string): number | null {
  return /^\d+$/.test(text.trim()) ? Number(text.trim()) : null;
}

/** Assign a video to a title show episode by hand, or take it out of title shows. */
function EpisodeAssignDialog({
  open, token, youtubeId, videoTitle = null, onClose, onSaved, videoEpisode, onReviewMove,
}: EpisodeAssignDialogProps) {
  const showLabelId = useId();
  // One request per open dialog: the caller's loaded episode when it has one.
  const ownEpisode = useVideoEpisode(open && !videoEpisode ? youtubeId : null, token);
  const { data, loading, error, assign } = videoEpisode ?? ownEpisode;
  const [showId, setShowId] = useState<number | null>(null);
  const [season, setSeason] = useState(FIRST_SEASON);
  const [episode, setEpisode] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // The change of a save that moves files, while this dialog's own review shows it.
  const [move, setMove] = useState<ReorganizeChange | null>(null);

  // Start from the current episode, else the first show, each time the dialog
  // opens; forget the previous video's values while the next one loads.
  useEffect(() => {
    if (!data) {
      setShowId(null);
      setSeason(FIRST_SEASON);
      setEpisode('');
      return;
    }
    const current = data.classification;
    const inTitleShow = current && current.kind === 'title' && data.shows.some((show) => show.id === current.showId);
    setShowId(inTitleShow ? current.showId : data.shows[0]?.id ?? null);
    setSeason(inTitleShow && current.season !== null ? String(current.season) : FIRST_SEASON);
    setEpisode(inTitleShow && current.episode !== null ? String(current.episode) : '');
    setSaveError(null);
  }, [data, open]);

  const save = async (assignment: EpisodeAssignment) => {
    setSaving(true);
    setSaveError(null);
    try {
      await assign(assignment);
      onSaved?.();
      onClose();
    } catch (err: unknown) {
      if (err instanceof ReorganizeRequiredError) {
        if (onReviewMove) {
          onReviewMove(err.change);
          onClose();
        } else {
          setMove(err.change);
        }
      } else {
        setSaveError(err instanceof Error && err.message ? err.message : SAVE_FAILED_MESSAGE);
      }
    } finally {
      setSaving(false);
    }
  };

  const seasonNumber = toNumber(season);
  const episodeNumber = toNumber(episode);
  const valid = Boolean(data && data.assignable) && showId !== null && isAssignableSeason(seasonNumber)
    && episodeNumber !== null && episodeNumber >= 1;
  const current = data?.classification ?? null;
  const inTitleShow = Boolean(current && current.kind === 'title' && !current.notAnEpisode);
  const canReset = Boolean(current && (current.notAnEpisode || current.source === 'manual'));
  const selectedShow = data?.shows.find((show) => show.id === showId);
  const seasonName = selectedShow && seasonNumber !== null ? selectedShow.seasonNames[seasonNumber] : undefined;
  const seasonHint = season.trim() !== '' && !isAssignableSeason(seasonNumber) ? SEASON_RANGE_TEXT : seasonName;

  return (
    <>
      <Dialog open={open && move === null} onClose={onClose} maxWidth="xs" fullWidth>
        <DialogTitle onClose={onClose}>Change episode</DialogTitle>
        <DialogContent>
          <Box className="flex flex-col gap-3 pt-2">
            {videoTitle && <Typography variant="body2" className="font-medium break-words">{videoTitle}</Typography>}
            {loading && !data && <CircularProgress size={24} />}
            {error && <Alert severity="error">{error}</Alert>}
            {data && !data.assignable && <Alert severity="info">{NO_SHOWS_NOTE}</Alert>}
            {data && data.assignable && (
              <>
                <Typography variant="body2" color="text.secondary">{describeCurrent(current)}</Typography>
                <FormControl fullWidth>
                  <InputLabel id={showLabelId} shrink>Show</InputLabel>
                  <Select
                    labelId={showLabelId}
                    size="small"
                    value={showId === null ? '' : String(showId)}
                    onChange={(event) => setShowId(Number(event.target.value))}
                  >
                    {data.shows.map((show) => <MenuItem key={show.id} value={String(show.id)}>{show.name}</MenuItem>)}
                  </Select>
                </FormControl>
                <Box className="flex flex-wrap gap-3">
                  <TextField
                    label="Season"
                    type="number"
                    size="small"
                    value={season}
                    onChange={(event) => setSeason(event.target.value)}
                    inputProps={{ min: 0, max: MAX_YEAR_SEASON }}
                    helperText={seasonHint || undefined}
                  />
                  <TextField
                    label="Episode"
                    type="number"
                    size="small"
                    value={episode}
                    onChange={(event) => setEpisode(event.target.value)}
                    inputProps={{ min: 1 }}
                  />
                </Box>
                <Typography variant="caption" color="text.secondary">{MANUAL_NOTE}</Typography>
              </>
            )}
            {saveError && <Alert severity="error">{saveError}</Alert>}
          </Box>
        </DialogContent>
        <DialogActions className="flex-wrap">
          {data && data.assignable && canReset && (
            <Button variant="text" disabled={saving} onClick={() => { void save({ automatic: true }); }}>Back to automatic</Button>
          )}
          {data && data.assignable && inTitleShow && (
            <Button variant="outlined" disabled={saving} onClick={() => { void save({ notAnEpisode: true }); }}>Not an episode</Button>
          )}
          <Button
            variant="contained"
            disabled={!valid || saving}
            loading={saving}
            onClick={() => {
              if (valid && showId !== null && seasonNumber !== null && episodeNumber !== null) {
                void save({ showId, season: seasonNumber, episode: episodeNumber });
              }
            }}
          >
            Assign
          </Button>
        </DialogActions>
      </Dialog>
      {move !== null && (
        // The server saves the assignment as the move starts, and the run moves the file: the caller
        // reads the episode again at both, so a review closed while the run goes on leaves nothing old.
        <ReorganizeDialog
          open
          token={token}
          change={move}
          onStarted={() => onSaved?.()}
          onFinished={() => onSaved?.()}
          onClose={() => {
            setMove(null);
            onClose();
          }}
        />
      )}
    </>
  );
}

export default EpisodeAssignDialog;
