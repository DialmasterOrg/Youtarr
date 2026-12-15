import { useEffect, useMemo, useState } from 'react';
import { ShowPoster, TitlePatternDraft, TitleShow, TitleShowDraft } from '../../../../types/titleShows';
import { rowsToSeasonNames, SeasonNameRow, seasonNamesToRows, seasonRowProblem } from './SeasonNamesEditor';

// Why Save is disabled, in the order they are checked; only the first that applies is shown.
const NEEDS_NAME = 'Name the show.';
const NEEDS_PATTERN = 'Write a pattern.';
const SEASON_NAMES_PROBLEM = 'Fix the season names.';
const NEEDS_POSTER_EPISODE = 'Choose an episode for the poster.';

export const DEFAULT_POSTER: ShowPoster = { source: 'first', youtubeId: null };

/** An episode's thumbnail chosen without an episode: the show can't be saved. */
export const posterNeedsEpisode = (poster: ShowPoster): boolean => poster.source === 'episode' && !poster.youtubeId;

export const EMPTY_PATTERN: TitlePatternDraft = {
  text: '', kind: 'simple', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title',
};

function toPatternDraft(pattern: TitlePatternDraft): TitlePatternDraft {
  const { text, kind, seasonSource, seasonFixed, episodeSource } = pattern;
  return { text, kind, seasonSource, seasonFixed: seasonSource === 'fixed' ? seasonFixed ?? null : null, episodeSource };
}

/**
 * A pattern being edited: the simple text it had before switching to regex
 * mode, and the regex a saved pattern had before switching to the simple
 * syntax, each for the way back; seasonSwitched: its Season became From the
 * title automatically, not by the user's choice. None of these is ever sent:
 * the draft takes the server's fields one by one (toPatternDraft).
 */
export type EditablePattern = TitlePatternDraft & { simpleText?: string; regexText?: string; seasonSwitched?: boolean };

export interface TitleShowForm {
  name: string;
  folderName: string;
  patterns: EditablePattern[];
  excludeText: string;
  seasonRows: SeasonNameRow[];
  /** The episode stays while another source is chosen, for the way back; the draft sends it only with source episode */
  poster: ShowPoster;
}

// A season captured from the title, as the server reads it: {season} in the simple syntax, a group
// named season in a regular expression (an escaped parenthesis opens no group).
const SEASON_GROUP = /(^|[^\\])\(\?P<season>/;
const capturesSeason = (pattern: EditablePattern): boolean =>
  (pattern.kind === 'regex' ? SEASON_GROUP.test(pattern.text) : pattern.text.includes('{season}'));

/**
 * A pattern after an edit. An edit of its text that makes it capture a season while its Season is still
 * the new pattern's Fixed season 1 takes the season from the title: the server ignores a captured season
 * for a fixed one, so every season would land in season 1 and its episodes collide. Never on load, after
 * another choice, or on a switch between the simple syntax and a regex. That automatic Season is undone
 * by any later change that drops the capture (a text edit, or Use the simple syntax bringing back a text
 * without {season}), since the server refuses From the title without one; a Season set by hand never is.
 */
function withSeasonRule(before: EditablePattern, after: EditablePattern): EditablePattern {
  if (after.seasonSource !== before.seasonSource || after.seasonFixed !== before.seasonFixed) {
    return { ...after, seasonSwitched: undefined };
  }
  if (before.seasonSwitched && after.seasonSource === 'title' && !capturesSeason(after)) {
    return { ...after, seasonSource: EMPTY_PATTERN.seasonSource, seasonFixed: EMPTY_PATTERN.seasonFixed, seasonSwitched: undefined };
  }
  const atDefault = after.seasonSource === EMPTY_PATTERN.seasonSource && after.seasonFixed === EMPTY_PATTERN.seasonFixed;
  if (!atDefault || before.kind !== after.kind || capturesSeason(before) || !capturesSeason(after)) return after;
  return { ...after, seasonSource: 'title', seasonSwitched: true };
}

const hasPatterns = (form: TitleShowForm): boolean =>
  form.patterns.length > 0 && form.patterns.every((pattern) => pattern.text.trim());

function saveProblem(form: TitleShowForm): string | null {
  if (!form.name.trim()) return NEEDS_NAME;
  if (!hasPatterns(form)) return NEEDS_PATTERN;
  if (form.seasonRows.some((row) => seasonRowProblem(row, form.seasonRows))) return SEASON_NAMES_PROBLEM;
  if (posterNeedsEpisode(form.poster)) return NEEDS_POSTER_EPISODE;
  return null;
}

/**
 * The editor's form for one title show, the draft it saves, and why it can't be saved yet;
 * previewable: it has the name and patterns a preview needs. Each opening starts from the kept
 * form (a save whose move review was cancelled) when there is one, else from the stored show.
 */
export function useTitleShowForm(open: boolean, show: TitleShow | null, kept: TitleShowForm | null = null) {
  const [form, setForm] = useState<TitleShowForm>(() => kept ?? initialForm(show));

  useEffect(() => {
    if (open) setForm(kept ?? initialForm(show));
  }, [open, show, kept]);

  // What the preview classifies: the poster takes no part, so a new choice asks no new classification.
  const previewDraft = useMemo<TitleShowDraft>(() => {
    const value: TitleShowDraft = {
      name: form.name.trim(),
      excludeTerms: form.excludeText.split('\n').map((term) => term.trim()).filter(Boolean),
      seasonNames: rowsToSeasonNames(form.seasonRows),
      patterns: form.patterns.map(toPatternDraft),
    };
    if (show) value.id = show.id;
    if (form.folderName.trim()) value.folderName = form.folderName.trim();
    return value;
  }, [form.name, form.excludeText, form.seasonRows, form.patterns, form.folderName, show]);

  const draft = useMemo<TitleShowDraft>(() => {
    const { source, youtubeId } = form.poster;
    return { ...previewDraft, poster: { source, youtubeId: source === 'episode' ? youtubeId : null } };
  }, [previewDraft, form.poster]);

  const problem = saveProblem(form);
  const update = (patch: Partial<TitleShowForm>) => setForm((current) => ({ ...current, ...patch }));
  /** One pattern's edit (its text, mode or sources), compared with the pattern before it */
  const setPattern = (position: number, pattern: EditablePattern) => setForm((current) => ({
    ...current,
    patterns: current.patterns.map((entry, i) => (i === position ? withSeasonRule(entry, pattern) : entry)),
  }));

  /** Back to a new show's empty form while the editor stays open (Save and add another) */
  const reset = () => setForm(initialForm(null));
  // The one problem the form can tie to a pattern: its empty text, once it is the reason Save is off.
  const patternProblems = form.patterns.map((pattern) => (problem === NEEDS_PATTERN && !pattern.text.trim() ? NEEDS_PATTERN : null));

  const previewable = Boolean(form.name.trim()) && hasPatterns(form);

  // The poster's missing episode keeps Save off but not the preview: the episodes to choose from come from it.
  const classifiable = problem === null || problem === NEEDS_POSTER_EPISODE;

  return {
    form, update, setPattern, reset, draft, previewDraft, valid: problem === null, classifiable, problem, patternProblems, previewable,
  };
}

function initialForm(show: TitleShow | null): TitleShowForm {
  if (!show) {
    return { name: '', folderName: '', patterns: [{ ...EMPTY_PATTERN }], excludeText: '', seasonRows: [], poster: { ...DEFAULT_POSTER } };
  }
  return {
    name: show.name,
    folderName: show.folderName,
    patterns: show.patterns.map(toPatternDraft),
    excludeText: show.excludeTerms.join('\n'),
    seasonRows: seasonNamesToRows(show.seasonNames),
    poster: show.poster ? { source: show.poster.source, youtubeId: show.poster.youtubeId ?? null } : { ...DEFAULT_POSTER },
  };
}

export default useTitleShowForm;
