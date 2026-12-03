import React from 'react';
import { useSubfolders } from '../../../hooks/useSubfolders';
import { SubfolderAutocomplete } from '../../shared/SubfolderAutocomplete';
import { ResolutionSelect } from '../../shared/ResolutionSelect';
import { AudioFormatSelect } from '../../shared/AudioFormatSelect';
import { Typography } from '../../ui';
import { isTvSubfolder } from '../../../utils/tvFolders';

export interface SubscriptionSettingsValues {
  video_quality: string | null;
  audio_format: string | null;
  sub_folder: string | null;
}

interface SubscriptionSettingsFieldsProps {
  token: string | null;
  values: SubscriptionSettingsValues;
  onChange: (patch: Partial<SubscriptionSettingsValues>) => void;
  globalQuality: string;
  defaultSubfolder: string | null;
  subfolderLabel: string;
  subfolderHelperText: string;
  /** Extra helper text appended when MP3 Only is chosen. */
  mp3OnlyHint?: string;
  /** Extra helper text appended when Video + MP3 is chosen. */
  videoMp3Hint?: string;
  /** Add Channel only: a TV folder can be chosen, saving the channel as a TV show */
  allowTvFolder?: boolean;
  disabled?: boolean;
}

const MP3_HELPER_TEXT = 'MP3 files are saved at 192kbps in the same folder as videos.';
const TV_FOLDER_CAPTION = 'Saved as a TV show (season folders and episode NFO files).';

/** Quality, download type, and subfolder pickers shared by the Add Channel and Add Playlist dialogs. */
const SubscriptionSettingsFields: React.FC<SubscriptionSettingsFieldsProps> = ({
  token,
  values,
  onChange,
  globalQuality,
  defaultSubfolder,
  subfolderLabel,
  subfolderHelperText,
  mp3OnlyHint = '',
  videoMp3Hint = '',
  allowTvFolder = false,
  disabled = false,
}) => {
  const { subfolders, tvSubfolders, loading: subfoldersLoading, createSubfolder } = useSubfolders(token);
  const isTvFolderChosen = allowTvFolder && isTvSubfolder(values.sub_folder, tvSubfolders);

  return (
    <div className="flex flex-col gap-4">
      <ResolutionSelect
        label="Video Quality"
        emptyLabel={`Using Global Setting (${globalQuality}p)`}
        value={values.video_quality}
        onChange={(value) => onChange({ video_quality: value })}
        disabled={disabled}
      />
      <AudioFormatSelect
        value={values.audio_format}
        onChange={(value) => onChange({ audio_format: value })}
        helperText={values.audio_format
          ? MP3_HELPER_TEXT + (values.audio_format === 'mp3_only' ? mp3OnlyHint : videoMp3Hint)
          : undefined}
        disabled={disabled}
        videoOnly={isTvFolderChosen}
      />
      <div>
        <SubfolderAutocomplete
          mode="channel"
          value={values.sub_folder}
          onChange={(value) => onChange({ sub_folder: value })}
          subfolders={subfolders}
          tvSubfolders={tvSubfolders}
          tvFoldersSelectable={allowTvFolder}
          loading={subfoldersLoading}
          createSubfolder={createSubfolder}
          defaultSubfolderDisplay={defaultSubfolder}
          label={subfolderLabel}
          helperText={subfolderHelperText}
          disabled={disabled}
        />
        {isTvFolderChosen && (
          <Typography variant="caption" color="text.secondary" className="mt-1 block">
            {TV_FOLDER_CAPTION}
          </Typography>
        )}
      </div>
    </div>
  );
};

export default SubscriptionSettingsFields;
