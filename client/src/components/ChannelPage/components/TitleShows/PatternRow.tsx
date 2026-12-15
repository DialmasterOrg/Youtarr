import React, { useId } from 'react';
import { Box, Button, FormControl, IconButton, InputLabel, MenuItem, Select, TextField, Typography } from '../../../ui';
import { ArrowDownward, ArrowUpward, Delete } from '../../../../lib/icons';
import { InfoTooltip } from '../../../shared/InfoTooltip';
import { EpisodeSource, SeasonSource } from '../../../../types/titleShows';
import { MAX_SEASON } from '../../../../utils/seasonNumbers';
import { EditablePattern } from './useTitleShowForm';

const SEASON_SOURCES: Array<{ value: SeasonSource; label: string }> = [
  { value: 'fixed', label: 'Fixed season' },
  { value: 'title', label: 'From the title ({season})' },
  { value: 'year', label: 'Upload year' },
];

const SWITCH_NEEDS_NAME_AND_PATTERN = 'Name the show and write a pattern first.';
const PATTERN_PLACEHOLDER = '^Show Name: Episode {episode} - {title}';
const REGEX_HELP = 'Python regular expression with named groups season, episode and title';
const SEASON_INFO = 'Fixed season: every match goes into the season you set. From the title: the number {season} finds. '
  + 'Upload year: one season per year, decided when a video downloads.';
const EPISODE_INFO = 'From the title: the number {episode} finds. Next number in the season: numbered in the order Youtarr '
  + 'learns of them. Upload time: numbered by upload date and time, for seasons by upload year.';

const EPISODE_SOURCES: Array<{ value: EpisodeSource; label: string }> = [
  { value: 'title', label: 'From the title ({episode})' },
  { value: 'order', label: 'Next number in the season' },
  { value: 'date', label: 'Upload time (year seasons)' },
];

export interface PatternRowProps {
  index: number;
  count: number;
  pattern: EditablePattern;
  /** The pattern as the preview compiled it, only while the preview is for the current text */
  compiledRegex: string | null;
  /** The show has no name or a pattern is empty, so no preview can compile this one */
  missingNameOrPattern: boolean;
  onChange: (pattern: EditablePattern) => void;
  onRemove: () => void;
  /** Move to another position */
  onMove: (to: number) => void;
  /** The pattern's own problem, shown under its text */
  problem?: string | null;
  /** What the preview read with the pattern */
  reading?: React.ReactNode;
  /** The text field, for inserting a placeholder at its cursor */
  inputRef?: React.Ref<HTMLInputElement>;
  onFocus?: () => void;
}

/** One title pattern of a show: its text, mode, and where season and episode numbers come from. */
function PatternRow({
  index, count, pattern, compiledRegex, missingNameOrPattern, onChange, onRemove, onMove, problem = null, reading = null, inputRef, onFocus,
}: PatternRowProps) {
  const seasonLabelId = useId();
  const episodeLabelId = useId();
  const switchReasonId = useId();
  const number = index + 1;
  const regex = pattern.kind === 'regex';

  // Regex mode starts from the compiled pattern; the way back restores the
  // simple text (regex text doesn't read as simple syntax). A regex that had
  // no simple text (a saved one) is kept while its text stands in for the
  // simple syntax, so it can be restored without a compiled preview.
  const switchMode = () => {
    if (regex) {
      onChange({
        ...pattern,
        kind: 'simple',
        text: pattern.simpleText ?? pattern.text,
        simpleText: undefined,
        regexText: pattern.simpleText ? undefined : pattern.text,
      });
    } else if (pattern.regexText) {
      onChange({ ...pattern, kind: 'regex', text: pattern.regexText, regexText: undefined });
    } else if (compiledRegex) {
      onChange({ ...pattern, kind: 'regex', text: compiledRegex, simpleText: pattern.text });
    }
  };
  const canSwitch = regex || Boolean(pattern.regexText) || Boolean(compiledRegex);
  // Only when it is true: while a preview of a complete show is on its way, the button just waits.
  const switchReason = !canSwitch && missingNameOrPattern ? SWITCH_NEEDS_NAME_AND_PATTERN : null;
  const setText = (text: string) => onChange(regex ? { ...pattern, text } : { ...pattern, text, regexText: undefined });

  return (
    <Box className="flex flex-col gap-2 rounded-[var(--radius-ui)] border border-border p-3">
      <Box className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
        <TextField
          ref={inputRef}
          label={`Pattern ${number}`}
          size="small"
          fullWidth
          shrinkLabel
          placeholder={regex ? undefined : PATTERN_PLACEHOLDER}
          className={regex ? '[&_input]:font-mono' : undefined}
          value={pattern.text}
          onChange={(event) => setText(event.target.value)}
          onFocus={onFocus}
          inputProps={{ spellCheck: false }}
          error={Boolean(problem)}
          helperText={problem || (regex ? REGEX_HELP : undefined)}
        />
        {/* A show keeps at least one pattern, and one pattern has nowhere to move. */}
        {count > 1 && (
          <Box className="ml-auto flex shrink-0 items-start gap-2">
            <IconButton aria-label={`Move pattern ${number} up`} size="small" disabled={index === 0} onClick={() => onMove(index - 1)}>
              <ArrowUpward size={16} />
            </IconButton>
            <IconButton aria-label={`Move pattern ${number} down`} size="small" disabled={index === count - 1} onClick={() => onMove(index + 1)}>
              <ArrowDownward size={16} />
            </IconButton>
            <IconButton aria-label={`Remove pattern ${number}`} size="small" onClick={onRemove}>
              <Delete size={16} />
            </IconButton>
          </Box>
        )}
      </Box>
      {/* Bottom-aligned: the selects carry their label above them, the number field on its border. */}
      <Box className="flex flex-wrap items-end gap-3">
        <Box className="flex items-center">
          <FormControl className="min-w-[180px]">
            <InputLabel id={seasonLabelId} shrink>Season</InputLabel>
            <Select
              labelId={seasonLabelId}
              size="small"
              value={pattern.seasonSource}
              onChange={(event) => onChange({ ...pattern, seasonSource: event.target.value as SeasonSource })}
            >
              {SEASON_SOURCES.map((source) => <MenuItem key={source.value} value={source.value}>{source.label}</MenuItem>)}
            </Select>
          </FormControl>
          <InfoTooltip text={SEASON_INFO} label="About Season" />
        </Box>
        {pattern.seasonSource === 'fixed' && (
          <TextField
            label="Season number"
            type="number"
            size="small"
            shrinkLabel
            className="w-[120px] [&_input]:min-h-[36px]"
            value={pattern.seasonFixed ?? ''}
            onChange={(event) => onChange({
              ...pattern, seasonFixed: event.target.value === '' ? null : Number(event.target.value),
            })}
            inputProps={{ min: 0, max: MAX_SEASON }}
          />
        )}
        <Box className="flex items-center">
          <FormControl className="min-w-[220px]">
            <InputLabel id={episodeLabelId} shrink>Episode</InputLabel>
            <Select
              labelId={episodeLabelId}
              size="small"
              value={pattern.episodeSource}
              onChange={(event) => onChange({ ...pattern, episodeSource: event.target.value as EpisodeSource })}
            >
              {EPISODE_SOURCES.map((source) => <MenuItem key={source.value} value={source.value}>{source.label}</MenuItem>)}
            </Select>
          </FormControl>
          <InfoTooltip text={EPISODE_INFO} label="About Episode" />
        </Box>
        <Button
          variant="text"
          size="small"
          className="min-h-[36px]"
          disabled={!canSwitch}
          aria-describedby={switchReason ? switchReasonId : undefined}
          onClick={switchMode}
        >
          {regex ? 'Use the simple syntax' : 'Edit as regular expression'}
        </Button>
        {switchReason && <Typography id={switchReasonId} variant="caption" color="text.secondary">{switchReason}</Typography>}
      </Box>
      {reading}
    </Box>
  );
}

export default PatternRow;
