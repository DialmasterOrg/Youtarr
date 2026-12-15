import React, { useMemo } from 'react';
import { OptionSelect } from './OptionSelect';
import { AUDIO_FORMAT_OPTIONS } from '../../utils/downloadOptions';

export interface AudioFormatSelectProps {
  value: string | null;
  onChange: (value: string | null) => void;
  label?: string;
  emptyLabel?: string;
  helperText?: React.ReactNode;
  disabled?: boolean;
  className?: string;
  labelId?: string;
  /** TV shows are video-only: the MP3 options stay listed but disabled */
  videoOnly?: boolean;
}

const VIDEO_ONLY_HELPER = 'TV shows are video-only.';

/** Download-type dropdown (video only / video + MP3 / MP3 only). */
export function AudioFormatSelect({
  label = 'Download Type',
  emptyLabel = 'Video Only (default)',
  videoOnly = false,
  helperText,
  ...rest
}: AudioFormatSelectProps) {
  const options = useMemo(
    () => (videoOnly ? AUDIO_FORMAT_OPTIONS.map((option) => ({ ...option, disabled: true })) : AUDIO_FORMAT_OPTIONS),
    [videoOnly]
  );
  return (
    <OptionSelect
      options={options}
      label={label}
      emptyLabel={emptyLabel}
      helperText={videoOnly ? VIDEO_ONLY_HELPER : helperText}
      {...rest}
    />
  );
}

export default AudioFormatSelect;
