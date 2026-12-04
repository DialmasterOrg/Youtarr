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
import TvFolderSetup from './TvFolderSetup';
import { YOUR_STEP_LINE } from '../../shared/LibraryCheck/LibraryCheckNotes';
import ChannelTvMediaServers from './ChannelTvMediaServers';

/** The server's refusal when it can't tell which Videos folder to switch back to. */
export const CHOOSE_VIDEOS_FOLDER_MESSAGE = 'Choose a Videos folder.';
const SWITCH_FAILED_MESSAGE = "Couldn't switch this channel between Videos and TV show.";
const HAS_DOWNLOADS_NOTE =
  'This channel already has downloaded videos. Moving them between Videos and TV shows is not available yet.';
const SWITCH_SAVES_NOTE = 'Switching saves right away.';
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
  /** Switches the channel's layout; rejects with the server's refusal message */
  onSwitch: (layout: LibraryLayout, folder?: string) => Promise<void>;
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
  const locked = !tv.canSwitch || pending || disabled;

  const runSwitch = async (layout: LibraryLayout, folder?: string) => {
    setPending(true);
    setSwitchError(null);
    try {
      await onSwitch(layout, folder);
      setStep('idle');
    } catch (err: unknown) {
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
      setSwitchError(err instanceof Error && err.message ? err.message : SWITCH_FAILED_MESSAGE);
    }
  };

  const settingUp = step === 'setupTv' && !isTv && tv.tvFolders.length === 0;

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
          {tv.canSwitch ? SWITCH_SAVES_NOTE : HAS_DOWNLOADS_NOTE}
        </Typography>
      </Box>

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
        <TvFolderSetup createSubfolder={createSubfolder} onSwitch={handleSetupSwitch} disabled={locked} />
      )}

      {isTv && (
        <ChannelTvMediaServers token={token} folder={tv.show?.libraryFolder ?? tv.libraryFolder} folderPath={tv.folderPath} />
      )}

      {settingUp && (
        <Box className="flex flex-col gap-1">
          <Typography variant="body2" className="font-medium">{YOUR_STEP_LINE}</Typography>
          <Typography variant="caption" color="text.secondary">{SETUP_AFTER_CREATE_LINE}</Typography>
        </Box>
      )}
    </Box>
  );
}

export default ChannelTvSection;
