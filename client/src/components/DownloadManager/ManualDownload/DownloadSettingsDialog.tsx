import React, { useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Typography,
  Box,
  Switch,
  FormControlLabel,
  Collapse,
  Alert,
  Paper,
  SelectChangeEvent
} from '../../ui';
import {
  Download as DownloadIcon,
  Settings as SettingsIcon,
  FolderOpen as FolderIcon,
  Gauge as QualityIcon,
  Video as VideocamIcon,
  Tv as TvIcon
} from '../../../lib/icons';
import { DownloadSettings } from './types';
import { SubfolderAutocomplete } from '../../shared/SubfolderAutocomplete';
import { ResolutionSelect } from '../../shared/ResolutionSelect';
import { OptionSelect, OptionSelectItem } from '../../shared/OptionSelect';
import { RatingSelect } from '../../shared/RatingSelect';
import { useSubfolders } from '../../../hooks/useSubfolders';
import { RESOLUTION_OPTIONS, AUDIO_FORMAT_OPTIONS, SelectOption } from '../../../utils/downloadOptions';
import { GLOBAL_DEFAULT_SENTINEL, ROOT_SENTINEL } from '../../../utils/channelHelpers';
import { addSubfolderPrefix } from '../../../utils/subfolderDisplay';

const LARGE_DOWNLOAD_WARNING_THRESHOLD = 50;
const TV_VIDEO_ONLY_HELPER = 'TV shows are video-only.';

// The destination override in a sentence, named as the picker shows it.
function describeOverrideFolder(value: string): string {
  if (value === GLOBAL_DEFAULT_SENTINEL) return 'the global default subfolder';
  if (value === ROOT_SENTINEL) return 'the root directory';
  return addSubfolderPrefix(value);
}

type FileStructureChoice = 'inherit' | 'flat' | 'subfolders';

// Four-state, unlike channel/playlist settings where a null audio_format means
// video only. Here the empty option means "no override" (channel/playlist setting
// applies); VIDEO_ONLY_CHOICE sends an explicit audioFormat: null to force video.
const VIDEO_ONLY_CHOICE = 'video_only';
const DOWNLOAD_TYPE_OPTIONS: SelectOption[] = [
  { value: VIDEO_ONLY_CHOICE, label: 'Video Only' },
  ...AUDIO_FORMAT_OPTIONS,
];

interface DownloadSettingsDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (settings: DownloadSettings | null) => void;
  videoCount?: number; // For manual downloads
  missingVideoCount?: number; // Number of videos that were previously downloaded but are now missing
  // Number of selected videos whose file exists on disk and will be overwritten
  replaceVideoCount?: number;
  // Number of selected videos excluded because they are no longer on YouTube
  unavailableVideoCount?: number;
  defaultResolution?: string;
  defaultVideoCount?: number; // For channel downloads
  mode?: 'manual' | 'channel'; // To differentiate between modes
  defaultResolutionSource?: 'channel' | 'global';
  defaultAudioFormat?: string | null; // For channel/playlist audio format default
  defaultAudioFormatSource?: 'channel' | 'playlist' | 'global';
  token?: string | null; // For fetching subfolders
  // Hides the "Allow re-downloading" switch and guarantees allowRedownload is
  // never emitted.
  hideRedownloadOption?: boolean;
  // Starting state of the "Protect this download" switch (manual mode only),
  // from the global protectManualDownloads setting.
  defaultProtect?: boolean;
  // The show of a channel saved as a TV show (channel page only). Without a
  // destination override its videos are saved as episodes, which are video-only.
  tvShowName?: string | null;
  // The channel has at least one active show inside it, so an episode may land in one.
  tvHasShows?: boolean;
}

const DownloadSettingsDialog: React.FC<DownloadSettingsDialogProps> = ({
  open,
  onClose,
  onConfirm,
  videoCount,
  missingVideoCount = 0,
  replaceVideoCount = 0,
  unavailableVideoCount = 0,
  defaultResolution = '1080',
  defaultVideoCount = 3,
  mode = 'manual',
  defaultResolutionSource = 'global',
  defaultAudioFormat = null,
  defaultAudioFormatSource = 'global',
  token = null,
  hideRedownloadOption = false,
  defaultProtect = false,
  tvShowName = null,
  tvHasShows = false
}) => {
  const [useCustomSettings, setUseCustomSettings] = useState(false);
  // Override controls default to "no override" (null) so that simply opening
  // the custom settings section never emits overrides the user didn't choose.
  const [resolution, setResolution] = useState<string | null>(null);
  const [channelVideoCount, setChannelVideoCount] = useState(defaultVideoCount);
  const [allowRedownload, setAllowRedownload] = useState(false);
  const [hasUserInteracted, setHasUserInteracted] = useState(false);
  const [subfolderOverride, setSubfolderOverride] = useState<string | null>(null);
  const [audioFormat, setAudioFormat] = useState<string | null>(null);
  const [rating, setRating] = useState<string | null>(null);
  const [fileStructure, setFileStructure] = useState<FileStructureChoice>('inherit');
  const [protect, setProtect] = useState(false);

  // Fetch available subfolders
  const { subfolders, tvSubfolders, loading: subfoldersLoading, createSubfolder } = useSubfolders(token);

  const selectedDefaultOption = RESOLUTION_OPTIONS.find((option) => option.value === defaultResolution);
  const defaultQualityLabel = selectedDefaultOption
    ? selectedDefaultOption.label
    : `${defaultResolution}p`;

  const getAudioFormatLabel = (format: string | null) => {
    if (!format) return 'Per channel settings (or video only)';
    if (format === 'video_mp3') return 'Video + MP3';
    if (format === 'mp3_only') return 'Audio Only (MP3)';
    return 'Video Only';
  };

  const defaultAudioFormatLabel = getAudioFormatLabel(defaultAudioFormat);

  // "No override" outcome for the Download Type select: show the actual
  // channel/playlist setting when the flow knows it (channel page, video
  // modal, playlist page); the paste flow can only state the per-video rule.
  const downloadTypeSettingLabel =
    DOWNLOAD_TYPE_OPTIONS.find((option) => option.value === defaultAudioFormat)?.label
    ?? 'Video Only';
  const downloadTypeEmptyLabel =
    defaultAudioFormatSource === 'channel'
      ? `No override (channel setting: ${downloadTypeSettingLabel})`
      : defaultAudioFormatSource === 'playlist'
        // Channel settings beat the playlist setting per video, so the playlist value is only the fallback.
        ? `No override (per channel, else playlist setting: ${downloadTypeSettingLabel})`
        : 'No override (per channel, else Video Only)';

  // The override is sent only with custom settings on (handleConfirm).
  const chosenFolder = useCustomSettings ? subfolderOverride : null;
  const savesAsEpisode = Boolean(tvShowName) && chosenFolder === null;
  const downloadTypeOptions = useMemo<OptionSelectItem[]>(
    () => (savesAsEpisode
      ? DOWNLOAD_TYPE_OPTIONS.map((option) => ({ ...option, disabled: option.value !== VIDEO_ONLY_CHOICE }))
      : DOWNLOAD_TYPE_OPTIONS),
    [savesAsEpisode]
  );

  const isMp3Format = audioFormat === 'video_mp3' || audioFormat === 'mp3_only';
  const downloadTypeHelperText = savesAsEpisode
    ? TV_VIDEO_ONLY_HELPER
    : isMp3Format
      ? 'MP3 files are saved at 192kbps in the same folder as videos.'
      : audioFormat === null && defaultAudioFormatSource === 'global'
        ? 'Configured channels use their Download Type setting; all other videos download as Video Only.'
        : undefined;

  // Auto-detect re-download need
  useEffect(() => {
    if (open && !hasUserInteracted) {
      setResolution(null);
      setChannelVideoCount(defaultVideoCount);
      setAudioFormat(null);
      setProtect(defaultProtect);
      setAllowRedownload(
        (missingVideoCount > 0 || replaceVideoCount > 0) && !hideRedownloadOption
      );
    }
  }, [open, hasUserInteracted, mode, missingVideoCount, replaceVideoCount, defaultVideoCount, hideRedownloadOption, defaultProtect]);

  useEffect(() => {
    if (!open) {
      setHasUserInteracted(false);
      setUseCustomSettings(false);
      setAllowRedownload(false);
      setResolution(null);
      setSubfolderOverride(null);
      setAudioFormat(null);
      setRating(null);
      setFileStructure('inherit');
    }
  }, [open]);

  const handleUseCustomToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    setUseCustomSettings(event.target.checked);
    setHasUserInteracted(true);
  };

  const handleVideoCountChange = (event: SelectChangeEvent<string>) => {
    const value = parseInt(event.target.value, 10);
    if (!isNaN(value)) {
      setChannelVideoCount(value);
      setHasUserInteracted(true);
    }
  };

  // Generate options for video count dropdown
  const getVideoCountOptions = () => {
    const options: number[] = [];
    // Always include 1-10
    for (let i = 1; i <= 10; i++) {
      options.push(i);
    }
    // If current value is greater than 10, include it as well
    if (channelVideoCount > 10 && !options.includes(channelVideoCount)) {
      options.push(channelVideoCount);
      options.sort((a, b) => a - b);
    }
    return options;
  };

  const handleConfirm = () => {
    try {
      const storageKey = mode === 'channel' ? 'youtarr_channel_settings' : 'youtarr_download_settings';
      const settingsToSave: Record<string, unknown> = {
        useCustom: useCustomSettings,
        resolution: resolution,
        allowRedownload: allowRedownload,
        rating: null,
      };
      if (mode === 'channel') {
        settingsToSave.videoCount = channelVideoCount;
      }
      localStorage.setItem(storageKey, JSON.stringify(settingsToSave));
    } catch (e) {
      console.error('Failed to save settings to localStorage:', e);
    }

    // Emit only fields the user genuinely overrode. Omitted fields fall through
    // to channel -> playlist -> global on the backend.
    const override: DownloadSettings = {};

    if (useCustomSettings) {
      if (resolution !== null) {
        override.resolution = resolution;
      }
      if (mode === 'channel' && channelVideoCount !== defaultVideoCount) {
        override.videoCount = channelVideoCount;
      }
      if (mode === 'manual') {
        if (subfolderOverride !== null) {
          override.subfolder = subfolderOverride;
        }
        if (audioFormat !== null) {
          override.audioFormat = audioFormat === VIDEO_ONLY_CHOICE ? null : audioFormat;
        }
        if (fileStructure !== 'inherit') {
          override.skipVideoFolder = fileStructure === 'flat';
        }
      }
      if (rating !== null) {
        override.rating = rating;
      }
    }

    if (allowRedownload && !hideRedownloadOption) {
      override.allowRedownload = true;
    }

    if (protect && mode === 'manual') {
      override.protect = true;
    }

    onConfirm(Object.keys(override).length === 0 ? null : override);
  };

  const handleCancel = () => {
    // Reset state
    setHasUserInteracted(false);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={handleCancel}
      maxWidth="lg"
      fullWidth
      BackdropProps={{ 'data-testid': 'dialog-backdrop' } as any}
    >
      <DialogTitle>
        <span className="flex items-center gap-2">
          <SettingsIcon size={20} data-testid="SettingsIcon" />
          Download Settings
        </span>
      </DialogTitle>

      <DialogContent>
        <Box className="pt-2">
          {/* Info Alert */}
          <Alert severity="info" className="mb-4">
            <Typography variant="body2">
              {mode === 'channel'
                ? 'Downloading new videos from auto-download enabled channels/tabs and playlists. Channel and playlist settings and filters will be applied per channel/playlist.'
                : videoCount === 1
                ? 'You are about to download 1 video.'
                : `You are about to download ${videoCount} videos.`}
            </Typography>
          </Alert>

          {typeof videoCount === 'number' && videoCount > LARGE_DOWNLOAD_WARNING_THRESHOLD && (
            <Alert severity="warning" className="mb-4">
              <Typography variant="body2">
                That is a large batch ({videoCount} videos). It may take a while and use
                significant disk space.
              </Typography>
            </Alert>
          )}

          {/* Warning for previously downloaded */}
          {missingVideoCount > 0 && (
            <Alert severity="warning" className="mb-4">
              <Typography variant="body2">
                {mode === 'manual' ? (
                  missingVideoCount === 1
                    ? '1 video was previously downloaded.'
                    : `${missingVideoCount} videos were previously downloaded.`
                ) : (
                  missingVideoCount === 1
                    ? 'Re-downloading 1 previously downloaded video.'
                    : `Re-downloading ${missingVideoCount} previously downloaded videos.`
                )}
              </Typography>
            </Alert>
          )}

          {replaceVideoCount > 0 && (
            <Alert severity="warning" className="mb-4">
              <Typography variant="body2">
                {replaceVideoCount === 1
                  ? '1 video already exists on disk and will be re-downloaded and replaced.'
                  : `${replaceVideoCount} videos already exist on disk and will be re-downloaded and replaced.`}
              </Typography>
            </Alert>
          )}

          {unavailableVideoCount > 0 && (
            <Alert severity="info" className="mb-4">
              <Typography variant="body2">
                {unavailableVideoCount === 1
                  ? '1 selected video is no longer available on YouTube and will be skipped.'
                  : `${unavailableVideoCount} selected videos are no longer available on YouTube and will be skipped.`}
              </Typography>
            </Alert>
          )}

          {/* These apply whether or not custom settings are on, so they sit outside the settings card. */}
          {(mode === 'manual' || !hideRedownloadOption) && (
            <Box className="flex flex-col items-start gap-3 mb-4">
              {mode === 'manual' && (
                <FormControlLabel
                  control={
                    <Switch
                      checked={protect}
                      onChange={(e) => {
                        setProtect(e.target.checked);
                        setHasUserInteracted(true);
                      }}
                      color="primary"
                    />
                  }
                  label="Protect this download from auto-removal"
                />
              )}

              {!hideRedownloadOption && (
                <FormControlLabel
                  control={
                    <Switch
                      checked={allowRedownload}
                      onChange={(e) => {
                        setAllowRedownload(e.target.checked);
                        setHasUserInteracted(true);
                      }}
                      color="primary"
                    />
                  }
                  label="Allow re-downloading previously fetched videos"
                />
              )}
            </Box>
          )}

          {tvShowName && chosenFolder === null && (
            <Box className="flex items-center gap-2 mb-4">
              <TvIcon size={16} className="shrink-0 text-muted-foreground" />
              <Typography variant="body2">
                {tvHasShows ? `Saves as an episode of ${tvShowName} or one of its shows.` : `Saves as an episode of ${tvShowName}.`}
              </Typography>
            </Box>
          )}
          {tvShowName && chosenFolder !== null && (
            <Alert severity="warning" className="mb-4">
              {`Saves as a regular video in ${describeOverrideFolder(chosenFolder)}, not as an episode. `
                + `It will not appear in ${tvShowName}${tvHasShows ? ' or its shows' : ''} `
                + 'on your media server until this channel\'s videos are next moved.'}
            </Alert>
          )}

          {/* Settings card: the switch is the header, the body swaps between the summary and the override fields. */}
          <Paper variant="outlined" className="border-border">
            <Box className="px-3 py-2.5 border-b border-border">
              <FormControlLabel
                control={
                  <Switch
                    checked={useCustomSettings}
                    onChange={handleUseCustomToggle}
                    color="primary"
                  />
                }
                label="Use custom settings for this download"
              />
            </Box>

            {/* Summary - Only shown when custom settings are OFF */}
            <Collapse in={!useCustomSettings} timeout={300}>
              <Box className="p-3" data-testid="settings-summary">
                <Box className="flex items-center gap-2 mb-3">
                  <QualityIcon size={16} className="shrink-0 text-muted-foreground" />
                  <Typography variant="body2">
                    <strong>Quality:</strong>{' '}
                    {mode === 'channel'
                      ? `Per channel/playlist (global ${defaultResolution}p)`
                      : defaultQualityLabel}
                  </Typography>
                </Box>

                <Box className="flex items-center gap-2 mb-3">
                  <FolderIcon size={16} className="shrink-0 text-muted-foreground" />
                  <Typography variant="body2">
                    <strong>Destination:</strong> Per channel settings (or global default)
                  </Typography>
                </Box>

                <Box className="flex items-center gap-2 mb-3">
                  <VideocamIcon size={16} className="shrink-0 text-muted-foreground" />
                  <Typography variant="body2">
                    <strong>Download Type:</strong> {defaultAudioFormatLabel}
                    {defaultAudioFormatSource === 'channel' && (
                      <Typography component="span" variant="caption" color="text.secondary" className="ml-1">
                        (channel)
                      </Typography>
                    )}
                  </Typography>
                </Box>

                {mode === 'channel' && (
                  <Box className="flex items-center gap-2 mb-3">
                    <DownloadIcon size={16} data-testid="DownloadIcon" className="shrink-0 text-muted-foreground" />
                    <Typography variant="body2">
                      <strong>Videos per channel:</strong> {defaultVideoCount}
                    </Typography>
                  </Box>
                )}

                <Typography variant="caption" color="text.secondary" className="block mt-2">
                  Configured channels will use their subfolder settings.
                  Enable custom settings to download MP3 audio.
                </Typography>
              </Box>
            </Collapse>

            {/* Custom Settings - Only shown when toggle is ON */}
            <Collapse in={useCustomSettings} timeout={300}>
              <Box data-testid="custom-settings-section" className="px-3 pt-3">
                {/* Resolution Selection */}
                <ResolutionSelect
                  className="mb-4"
                  value={resolution}
                  emptyLabel="No override (use channel/playlist settings)"
                  onChange={(value) => {
                    setResolution(value);
                    setHasUserInteracted(true);
                  }}
                  helperText="YouTube will provide the best available quality up to your selected resolution."
                />

                {(resolution === '2160' || resolution === '1440') && (
                  <Alert severity="warning" className="mb-4">
                    <Typography variant="body2">
                      {resolution === '2160'
                        ? '4K videos may take significantly longer to download and use more storage space. '
                        : ''}
                      YouTube only provides H.264 MP4 up to 1080p, so {resolution === '2160' ? '4K' : '1440p'} uses VP9 or AV1 (remuxed into MP4). Older Plex clients without native VP9/AV1 decode (Apple TV HD, iOS, older Rokus) may transcode.
                    </Typography>
                  </Alert>
                )}

                {/* Videos Per Channel - Channel mode only */}
                {mode === 'channel' && (
                  <FormControl fullWidth className="mb-4">
                    <InputLabel id="video-count-select-label">Number of videos to download per channel</InputLabel>
                    <Select
                      labelId="video-count-select-label"
                      id="video-count-select"
                      value={String(channelVideoCount)}
                      label="Number of videos to download per channel"
                      onChange={handleVideoCountChange}
                    >
                      {getVideoCountOptions().map(count => (
                        <MenuItem key={count} value={count}>
                          {count} {count === 1 ? 'video' : 'videos'}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                )}

                {/* Subfolder Override - Manual mode only */}
                {mode === 'manual' && (
                  <>
                    <Box className="mb-4">
                      <SubfolderAutocomplete
                        mode="download"
                        value={subfolderOverride}
                        onChange={(newValue) => {
                          setSubfolderOverride(newValue);
                          setHasUserInteracted(true);
                        }}
                        subfolders={subfolders}
                        tvSubfolders={tvSubfolders}
                        loading={subfoldersLoading}
                        createSubfolder={createSubfolder}
                        label="Override Destination"
                        helperText="Configured channels use their subfolder, unconfigured channels use global default."
                      />
                    </Box>

                    <OptionSelect
                      className="mb-4 audio-control audio-control--download-type"
                      options={downloadTypeOptions}
                      label="Download Type"
                      emptyLabel={downloadTypeEmptyLabel}
                      value={audioFormat}
                      onChange={(value) => {
                        setAudioFormat(value);
                        setHasUserInteracted(true);
                      }}
                      helperText={downloadTypeHelperText}
                    />

                    <RatingSelect
                      className="mb-4"
                      value={rating}
                      onChange={(value) => {
                        setRating(value);
                        setHasUserInteracted(true);
                      }}
                      emptyLabel="No override"
                      showBadge
                    />

                    <FormControl fullWidth className="mb-1">
                      <InputLabel id="download-file-structure-label">Video File Structure</InputLabel>
                      <Select
                        labelId="download-file-structure-label"
                        value={fileStructure}
                        onChange={(e: SelectChangeEvent<string>) => {
                          setFileStructure(e.target.value as FileStructureChoice);
                          setHasUserInteracted(true);
                        }}
                        label="Video File Structure"
                      >
                        <MenuItem value="inherit">Use channel/global settings</MenuItem>
                        <MenuItem value="flat">Force flat (no video subfolders)</MenuItem>
                        <MenuItem value="subfolders">Force individual video subfolders</MenuItem>
                      </Select>
                    </FormControl>
                    <Typography variant="caption" color="text.secondary" className="mb-4 block">
                      Flat saves files directly in the channel folder; individual subfolders creates a
                      folder per video. &quot;Use channel/global settings&quot; applies each channel&apos;s own
                      setting, or the global default.
                    </Typography>
                  </>
                )}
              </Box>
            </Collapse>
          </Paper>
        </Box>
      </DialogContent>

      <DialogActions>
        <Button onClick={handleCancel} color="inherit">
          Cancel
        </Button>
        <Button
          onClick={handleConfirm}
          variant="contained"
          startIcon={<DownloadIcon data-testid="DownloadIcon" />}
          color="primary"
        >
          Start Download
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default DownloadSettingsDialog;
