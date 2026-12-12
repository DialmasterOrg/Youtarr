import React, { useState } from 'react';
import { Accordion, AccordionDetails, AccordionSummary, Box, TextField } from '../../../ui';
import { InfoTooltip } from '../../../shared/InfoTooltip';
import SeasonNamesEditor, { SeasonNameRow } from './SeasonNamesEditor';

const EXCLUDE_LABEL = 'Exclude titles containing';
const EXCLUDE_INFO = 'One per line. A title containing any of them never joins this show (another show can still take it).';
const EXCLUDE_PLACEHOLDER = 'Official Trailer';

interface TitleShowMoreOptionsProps {
  excludeText: string;
  onExcludeChange: (excludeText: string) => void;
  seasonRows: SeasonNameRow[];
  onSeasonRowsChange: (seasonRows: SeasonNameRow[]) => void;
  /** Open when the editor opens (the show has exclude terms or season names) */
  defaultOpen: boolean;
  /** Kept open while a season name keeps the show from saving */
  forceOpen: boolean;
  plexConnected?: boolean;
}

/** A show's exclude terms and season names, folded away until wanted. */
function TitleShowMoreOptions({
  excludeText, onExcludeChange, seasonRows, onSeasonRowsChange, defaultOpen, forceOpen, plexConnected = false,
}: TitleShowMoreOptionsProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <Accordion expanded={open || forceOpen} onChange={(_event, expanded) => setOpen(expanded)}>
      <AccordionSummary>More options</AccordionSummary>
      <AccordionDetails className="flex flex-col gap-4 pt-2">
        <Box className="flex items-start gap-1">
          <TextField
            label={EXCLUDE_LABEL} multiline rows={3} size="small" fullWidth shrinkLabel placeholder={EXCLUDE_PLACEHOLDER}
            value={excludeText} onChange={(event) => onExcludeChange(event.target.value)}
          />
          <InfoTooltip text={EXCLUDE_INFO} label={`About ${EXCLUDE_LABEL}`} />
        </Box>
        <SeasonNamesEditor rows={seasonRows} onChange={onSeasonRowsChange} showPlexHint={plexConnected} />
      </AccordionDetails>
    </Accordion>
  );
}

export default TitleShowMoreOptions;
