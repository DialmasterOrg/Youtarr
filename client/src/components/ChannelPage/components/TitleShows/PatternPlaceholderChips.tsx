import React from 'react';
import { Box, Chip, Tooltip, Typography } from '../../../ui';

const PLACEHOLDERS: Array<{ text: string; meaning: string }> = [
  { text: '{episode}', meaning: 'The episode number in the title.' },
  { text: '{season}', meaning: 'The season number in the title.' },
  { text: '{title}', meaning: 'The rest of the title, used as the episode\'s name.' },
];

interface PatternPlaceholderChipsProps {
  onInsert: (placeholder: string) => void;
}

/** Placeholders to insert into the pattern last edited, at its cursor. */
function PatternPlaceholderChips({ onInsert }: PatternPlaceholderChipsProps) {
  return (
    <Box className="flex flex-wrap items-center gap-2">
      <Typography variant="caption" color="text.secondary">Insert:</Typography>
      {PLACEHOLDERS.map(({ text, meaning }) => (
        <Tooltip key={text} title={meaning} arrow placement="top">
          <Chip label={text} variant="outlined" size="small" className="font-mono" onClick={() => onInsert(text)} />
        </Tooltip>
      ))}
    </Box>
  );
}

export default PatternPlaceholderChips;
