import React, { useId, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Typography,
} from '../../ui';
import { ChannelTvState, LibraryLayout } from '../../../types/tvShows';
import type { ReorganizeChange } from '../../../types/reorganize';
import TvFolderSetup from './TvFolderSetup';
import { YOUR_STEP_LINE } from '../../shared/LibraryCheck/LibraryCheckNotes';
import ChannelTvMediaServers from './ChannelTvMediaServers';
import { useReorganizeRun } from '../../shared/Reorganize/hooks/useReorganizeRun';
import { ReorganizeRequiredError } from '../../shared/Reorganize/reorganizeErrors';
import { notMovedLine, resultLines } from '../../shared/Reorganize/reorganizeText';

/** The server's refusal when it can't tell which Videos folder to switch back to. */
export const CHOOSE_VIDEOS_FOLDER_MESSAGE = 'Choose a Videos folder.';
const SWITCH_FAILED_MESSAGE = "Couldn't switch this channel between Videos and TV show.";
const HAS_DOWNLOADS_NOTE = 'This channel has downloaded videos. Switching moves them; you review the move first.';
const SWITCH_SAVES_NOTE = 'Switching saves right away.';
const SAVED_LINE = 'Saved.';
// The lock's own text: a main folder move counts folders, not this channel's videos.
const MAIN_FOLDER_MOVING_LINE = 'Downloads are being moved. Try again when that finishes.';
// The lock's channel text, while the move's counts are not known (not loaded, or the request failed).
const CHANNEL_MOVING_LINE = "This channel's downloads are being moved. Try again when that finishes.";
const RETRY_FAILED_MESSAGE = 'Failed to retry the move';
const NO_VIDEOS_FOLDER_MESSAGE = 'No Videos folder exists yet.';
const SETUP_AFTER_CREATE_LINE = 'After you create the folder, the steps for each of your media servers appear here.';

type Step = 'idle' | 'pickTv' | 'pickVideos' | 'setupTv';

export interface ChannelTvSectionProps {
  channelName: string;
  tv: ChannelTvState | null;
  loading: boolean;
  error: string | null;
  /** Videos folder names (no __ prefix), for the Videos folder picker */
  videosFolders: string[];
  /**
   * Switches the channel's layout; rejects with the server's refusal message, or with a
   * ReorganizeRequiredError when the switch moves downloaded videos
   */
  onSwitch: (layout: LibraryLayout, folder?: string) => Promise<void>;
  /** Review the move a switch needs (the change the server resolved), instead of switching */
  onReviewMove: (change: ReorganizeChange) => void;
  /** Show a move and its result */
  onOpenRun: (runId: number) => void;
  /** A switch or a move was saved in this dialog */
  savedHere: boolean;
  createSubfolder: (name: string, layout: LibraryLayout) => Promise<void>;
  /** Session token for the media server library check */
  token: string | null;
  disabled?: boolean;
}

/** A folder name as the user sees it: "__Name", or the main folder for "". */
const folderLabel = (name: string): string => (name ? `__${name}` : 'Main folder');

interface FolderPickerProps {
  prompt: string;
  label: string;
  folders: string[];
  value: string;
  onChange: (value: string) => void;
  actionLabel: string;
  onConfirm: () => void;
  disabled: boolean;
}

function FolderPicker({ prompt, label, folders, value, onChange, actionLabel, onConfirm, disabled }: FolderPickerProps) {
  const labelId = useId();
  return (
    <Box className="flex flex-col gap-2 rounded-[var(--radius-ui)] border border-border p-3">
      <Typography variant="body2">{prompt}</Typography>
      <FormControl fullWidth>
        <InputLabel id={labelId} shrink>
          {label}
        </InputLabel>
        <Select
          labelId={labelId}
          size="small"
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(String(event.target.value))}
        >
          {folders.map((folder) => (
            <MenuItem key={folder || '(main)'} value={folder}>
              {folderLabel(folder)}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      <Box>
        <Button variant="contained" size="small" disabled={disabled} onClick={onConfirm}>
          {actionLabel}
        </Button>
      </Box>
    </Box>
  );
}

/** Channel Settings section that switches a channel between Videos and TV show. */
function ChannelTvSection({
  channelName,
  tv,
  loading,
  error,
  videosFolders,
  onSwitch,
  onReviewMove,
  onOpenRun,
  savedHere,
  createSubfolder,
  token,
  disabled = false,
}: ChannelTvSectionProps) {
  const headingId = useId();
  const [step, setStep] = useState<Step>('idle');
  const [pending, setPending] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [tvChoice, setTvChoice] = useState('');
  const [videosChoice, setVideosChoice] = useState('');
  const [retryError, setRetryError] = useState<string | null>(null);
  // The setup's create was refused because the main folder is in use, which this channel's answer did not say.
  const [mainFolderRefused, setMainFolderRefused] = useState(false);

  // The move covering the channel (its counts), else the one that left videos behind (its Retry).
  const moveState = tv?.reorganize;
  const running = Boolean(moveState?.running);
  const unmoved = running ? null : moveState?.unmoved ?? null;
  const shownRunId = running ? moveState?.runId ?? null : unmoved?.runId ?? null;
  const { run, retry, retrying } = useReorganizeRun(token, shownRunId);

  if (!tv) {
    if (error && !loading) {
      return <Alert severity="error">{error}</Alert>;
    }
    return (
      <Box className="flex justify-center py-10">
        <CircularProgress />
      </Box>
    );
  }

  const isTv = tv.layout === 'tv';
  const locked = !tv.canSwitch || running || pending || disabled;

  // The server saved nothing: the switch moves downloaded videos, so the review
  // of the move it resolved saves it instead. Not an error.
  const reviewMove = (err: ReorganizeRequiredError) => {
    setStep('idle');
    onReviewMove(err.change);
  };

  const runSwitch = async (layout: LibraryLayout, folder?: string) => {
    setPending(true);
    setSwitchError(null);
    try {
      await onSwitch(layout, folder);
      setStep('idle');
    } catch (err: unknown) {
      if (err instanceof ReorganizeRequiredError) {
        reviewMove(err);
        return;
      }
      const message = err instanceof Error && err.message ? err.message : SWITCH_FAILED_MESSAGE;
      if (layout === 'videos' && folder === undefined && message === CHOOSE_VIDEOS_FOLDER_MESSAGE) {
        setVideosChoice(videosFolders[0] ?? '');
        setStep('pickVideos');
      } else {
        setSwitchError(message);
      }
    } finally {
      setPending(false);
    }
  };

  const chooseVideos = () => {
    setSwitchError(null);
    if (!isTv) {
      setStep('idle');
      return;
    }
    void runSwitch('videos');
  };

  const chooseTv = () => {
    setSwitchError(null);
    if (isTv) {
      setStep('idle');
      return;
    }
    if (tv.tvFolders.length === 1) {
      void runSwitch('tv');
      return;
    }
    if (tv.tvFolders.length > 1) {
      setTvChoice(tv.tvFolders[0]);
      setStep('pickTv');
      return;
    }
    setStep('setupTv');
  };

  // The folder exists once the switch is reached, so a refusal is shown here, not in
  // the form: the form closes as soon as the reloaded state lists the new folder.
  const handleSetupSwitch = async (layout: LibraryLayout, folder: string) => {
    setSwitchError(null);
    try {
      await onSwitch(layout, folder);
      setStep('idle');
    } catch (err: unknown) {
      if (err instanceof ReorganizeRequiredError) {
        reviewMove(err);
        return;
      }
      setSwitchError(err instanceof Error && err.message ? err.message : SWITCH_FAILED_MESSAGE);
    }
  };

  const retryMove = async () => {
    setRetryError(null);
    try {
      onOpenRun(await retry());
    } catch (err: unknown) {
      setRetryError(err instanceof Error && err.message ? err.message : RETRY_FAILED_MESSAGE);
    }
  };

  // The count, unless the loaded move's own result leads with the nothing-moved
  // line (the shared rule: only a move between Videos and TV show has a type to
  // switch back to). Until the move loads, its folders are unknown.
  const countLine = `${notMovedLine(unmoved?.failed ?? 0)}.`;
  const resultLead = run && unmoved && run.id === unmoved.runId ? resultLines(run)[0] : undefined;
  const unmovedLine = run && resultLead && resultLead !== notMovedLine(run.failed) ? resultLead : countLine;

  const settingUp = step === 'setupTv' && !isTv && tv.tvFolders.length === 0;
  // Over a used main folder the setup creates nothing here: it links the main folder move instead.
  const mainFolderInUse = tv.mainFolderInUse === true || mainFolderRefused;

  const destination = isTv
    ? `Episodes go to ${folderLabel(tv.show?.libraryFolder ?? tv.libraryFolder)}/${tv.show?.folderName ?? channelName}/Season YYYY/`
    : `Videos are saved movie-style in ${folderLabel(tv.libraryFolder)}.`;

  return (
    <Box className="flex flex-col gap-4">
      <Box className="flex flex-col gap-2">
        <Typography id={headingId} variant="subtitle2" className="font-semibold">
          Show this channel as
        </Typography>
        <Box role="group" aria-labelledby={headingId} className="flex flex-wrap gap-2">
          <Button
            variant={isTv ? 'outlined' : 'contained'}
            color={isTv ? 'inherit' : 'primary'}
            size="small"
            aria-pressed={!isTv}
            disabled={locked}
            onClick={chooseVideos}
          >
            Videos
          </Button>
          <Button
            variant={isTv ? 'contained' : 'outlined'}
            color={isTv ? 'primary' : 'inherit'}
            size="small"
            aria-pressed={isTv}
            disabled={locked}
            onClick={chooseTv}
          >
            TV show
          </Button>
        </Box>
        <Typography variant="body2" color="text.secondary">
          {destination}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {tv.hasDownloads ? HAS_DOWNLOADS_NOTE : SWITCH_SAVES_NOTE}
        </Typography>
        {savedHere && (
          <Typography variant="caption" color="success">
            {SAVED_LINE}
          </Typography>
        )}
        {running && (
          <Typography variant="body2">
            {!run && CHANNEL_MOVING_LINE}
            {run && (run.kind === 'mainFolder'
              ? MAIN_FOLDER_MOVING_LINE
              : `This channel's videos are being moved (${run.moved + run.failed} of ${run.total}).`)}
          </Typography>
        )}
      </Box>

      {unmoved && (
        <Alert severity="warning">
          <Typography variant="body2">{unmovedLine}</Typography>
          <Box className="mt-2 flex flex-wrap gap-2">
            <Button size="small" variant="outlined" onClick={() => { void retryMove(); }} loading={retrying} disabled={retrying}>
              Retry
            </Button>
            <Button size="small" variant="text" onClick={() => onOpenRun(unmoved.runId)}>
              See why
            </Button>
          </Box>
        </Alert>
      )}

      {retryError && (
        <Alert severity="error" onClose={() => setRetryError(null)}>
          {retryError}
        </Alert>
      )}

      {error && <Alert severity="error">{error}</Alert>}

      {switchError && (
        <Alert severity="error" onClose={() => setSwitchError(null)}>
          {switchError}
        </Alert>
      )}

      {step === 'pickTv' && !isTv && (
        <FolderPicker
          prompt="Choose the TV shows folder for this channel's show."
          label="TV shows folder"
          folders={tv.tvFolders}
          value={tvChoice}
          onChange={setTvChoice}
          actionLabel="Switch to TV show"
          onConfirm={() => { void runSwitch('tv', tvChoice); }}
          disabled={locked}
        />
      )}

      {step === 'pickVideos' && isTv && (videosFolders.length > 0 ? (
        <FolderPicker
          prompt="Choose the Videos folder to save this channel in."
          label="Videos folder"
          folders={videosFolders}
          value={videosChoice}
          onChange={setVideosChoice}
          actionLabel="Switch to Videos"
          onConfirm={() => { void runSwitch('videos', videosChoice); }}
          disabled={locked}
        />
      ) : (
        <Alert severity="warning">{NO_VIDEOS_FOLDER_MESSAGE}</Alert>
      ))}

      {settingUp && (
        <TvFolderSetup createSubfolder={createSubfolder} onSwitch={handleSetupSwitch} mainFolderInUse={mainFolderInUse}
          onMainFolderInUse={() => setMainFolderRefused(true)} disabled={locked} />
      )}

      {isTv && (
        <ChannelTvMediaServers token={token} folder={tv.show?.libraryFolder ?? tv.libraryFolder} folderPath={tv.folderPath} />
      )}

      {settingUp && !mainFolderInUse && (
        <Box className="flex flex-col gap-1">
          <Typography variant="body2" className="font-medium">{YOUR_STEP_LINE}</Typography>
          <Typography variant="caption" color="text.secondary">{SETUP_AFTER_CREATE_LINE}</Typography>
        </Box>
      )}
    </Box>
  );
}

export default ChannelTvSection;
