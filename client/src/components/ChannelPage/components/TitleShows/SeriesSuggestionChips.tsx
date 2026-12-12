import React, { useState } from 'react';
import { Box, Button, Chip, Tooltip, Typography } from '../../../ui';
import { InfoTooltip } from '../../../shared/InfoTooltip';
import { SeriesSuggestion } from './seriesSuggestions';

const HEADING = 'Found in this channel\'s titles';
const INFO = 'Videos whose titles share a name and an episode number. Pick one to fill in the show\'s name and pattern; '
  + 'you can change both. Titles another show already takes are not listed.';
/** More than this many are folded behind Show all. */
const SHOWN_AT_FIRST = 8;

// Names that read the same on screen: case, spacing and curly or straight quotes aside.
const lookKey = (name: string): string => name.replace(/\s+/g, ' ').trim().toLowerCase()
  .replace(/[\u2018\u2019]/g, '\'').replace(/[\u201c\u201d]/g, '"');

function accessibleName(suggestion: SeriesSuggestion, cut: boolean, twin: boolean): string {
  const videos = cut ? `at least ${suggestion.count} videos` : `${suggestion.count} videos`;
  return `Use ${suggestion.name}, ${videos}${twin ? `, like "${suggestion.example}"` : ''}`;
}

interface SeriesSuggestionChipsProps {
  suggestions: SeriesSuggestion[];
  /** The titles were cut by the server: each count is a lower bound */
  cut?: boolean;
  onPick: (suggestion: SeriesSuggestion) => void;
}

/** The series found in the titles no show takes, each a chip that fills in a new show. */
function SeriesSuggestionChips({ suggestions, cut = false, onPick }: SeriesSuggestionChipsProps) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? suggestions : suggestions.slice(0, SHOWN_AT_FIRST);
  const nameCounts = new Map<string, number>();
  for (const suggestion of shown) nameCounts.set(lookKey(suggestion.name), (nameCounts.get(lookKey(suggestion.name)) ?? 0) + 1);

  return (
    <Box className="flex flex-col gap-1">
      <Box className="flex items-center">
        <Typography variant="body2" className="font-semibold">{HEADING}</Typography>
        <InfoTooltip text={INFO} label={`About ${HEADING}`} />
      </Box>
      <Box className="flex flex-wrap items-center gap-2">
        {shown.map((suggestion) => (
          <Tooltip key={suggestion.pattern} title={suggestion.example} arrow placement="top">
            <Chip
              label={`${suggestion.name} (${suggestion.count}${cut ? '+' : ''})`}
              aria-label={accessibleName(suggestion, cut, (nameCounts.get(lookKey(suggestion.name)) ?? 0) > 1)}
              variant="outlined"
              color="primary"
              size="small"
              className="max-w-full"
              onClick={() => onPick(suggestion)}
            />
          </Tooltip>
        ))}
        {!showAll && suggestions.length > SHOWN_AT_FIRST && (
          <Button variant="text" size="small" onClick={() => setShowAll(true)}>{`Show all ${suggestions.length}`}</Button>
        )}
      </Box>
    </Box>
  );
}

export default SeriesSuggestionChips;
