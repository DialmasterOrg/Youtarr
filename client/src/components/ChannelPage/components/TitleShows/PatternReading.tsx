import React from 'react';
import { Typography } from '../../../ui';
import { cn } from '../../../../lib/cn';
import { PreviewEpisode, TitleShowPreview } from '../../../../types/titleShows';

const NONE = 'No title becomes an episode through this pattern yet.';

function exampleText(example: PreviewEpisode): string {
  if (example.status === 'pending_number' || !example.code) return `"${example.title}" is numbered when it downloads.`;
  if (!example.episodeTitle) return `"${example.title}" is ${example.code}.`;
  return `"${example.title}" is ${example.code}, named "${example.episodeTitle}".`;
}

/**
 * What one pattern does to the channel's titles: how many of the show's listed episodes it gives
 * (hand-assigned episodes, pattern index -1, never count; duplicates and not supported titles are no
 * episodes) and the first of them. The server cuts a show's episode list at 500, so a cut list gives
 * only a lower bound, and a pattern missing from it says nothing.
 */
export function patternReading(preview: TitleShowPreview | null, showKey: string, index: number): string | null {
  const show = preview?.shows.find((entry) => entry.key === showKey);
  if (!show) return null;
  const own = show.episodes.filter((entry) => entry.patternIndex === index);
  if (own.length === 0) return show.truncated ? null : NONE;
  const count = own.length === 1 ? '1 title becomes an episode.' : `${own.length} titles become episodes.`;
  return `${show.truncated ? `At least ${count}` : count} ${exampleText(own[0])}`;
}

interface PatternReadingProps {
  /** The latest preview, possibly of text typed before */
  preview: TitleShowPreview | null;
  /** The preview is for the patterns as they are on screen */
  current: boolean;
  showKey: string;
  index: number;
  /** The pattern has no text: nothing to read */
  empty: boolean;
}

/**
 * The line under a pattern saying what it does. While the preview of the text on screen is on its way,
 * the last line stays, dimmed and marked busy, so nothing below jumps at every pause in typing.
 */
function PatternReading({ preview, current, showKey, index, empty }: PatternReadingProps) {
  const text = empty ? null : patternReading(preview, showKey, index);
  if (!text) return null;
  return (
    <Typography
      variant="caption"
      color="text.secondary"
      aria-busy={current ? undefined : true}
      className={cn('break-words transition-opacity', !current && 'opacity-60')}
    >
      {text}
    </Typography>
  );
}

export default PatternReading;
