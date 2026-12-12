import { MAX_SEASON } from '../../../../utils/seasonNumbers';

/**
 * Series found in video titles: titles that share the text before an episode
 * marker ("Final Life: Episode 7"), each offered as a show with a pattern in
 * the simple syntax (server/modules/tvShows/patternCompiler.js).
 */
export interface SeriesSuggestion {
  name: string;
  /** Titles the pattern takes */
  count: number;
  example: string;
  pattern: string;
  /** title: the pattern captures {season}; fixed: everything is season 1 */
  seasonSource: 'fixed' | 'title';
}

/** A series needs at least this many titles. */
const MIN_TITLES = 2;
/** A number ending a name is a season only when the name occurs with this many different numbers. */
const MIN_SEASONS = 2;
/** The server refuses longer patterns. */
const MAX_PATTERN_LENGTH = 500;

// A marker starts after the start of the title or a character that is not a
// letter or digit ("Step 5" is no episode), and its number ends the same way
// ("Episode 5x" is none). The leading group takes that character, since a
// lookbehind would break the page in older Safari.
const BEFORE = '(^|[^A-Za-z0-9])';
const AFTER = '(?![A-Za-z0-9])';
const DIGITS = '([0-9]+)';
const SEPARATOR_CHARS = ':\\-|,\\u2013\\u2014';

// Season forms: S2E5, S2 E5, Season 2 Episode 5, Season 2, Ep. 5.
const SEASON_MARKER = new RegExp(
  `${BEFORE}(Season\\s*|S)${DIGITS}(\\s*[${SEPARATOR_CHARS}]?\\s*)(Episode\\s*|Ep\\.\\s*|Ep\\s*|E)${DIGITS}${AFTER}`, 'i',
);
// Episode forms, in priority order after the season forms.
const EPISODE_MARKERS = ['Episode\\s*', 'Ep\\.\\s*', 'Ep\\s*', 'Part\\s*', 'Pt\\.\\s*', '#']
  .map((word) => new RegExp(`${BEFORE}(${word})${DIGITS}${AFTER}`, 'i'));

// What may end a series name before its marker: separators, an opening bracket, whitespace.
const NAME_END = new RegExp(`[\\s${SEPARATOR_CHARS}([{]+$`);
// A name ending in a number, which may be a season ("Hermitcraft 10").
const NAME_NUMBER = /^(.*[^0-9\s])\s*([0-9]+)$/;
// Only a word before that number makes it a season: "Minecraft 1.20" and "Stream 12/05" are names.
// "Dark Souls 2/3" and "Top 5/10" merge too: nothing in the titles tells them from seasons.
const ENDS_IN_LETTER = /\p{L}$/u;
// The episode title after the number: a separator, then text.
const TAIL = new RegExp(`^(\\s*)([${SEPARATOR_CHARS}])(\\s*)(\\S[\\s\\S]*)$`);
// Characters the simple syntax reads as syntax (* and placeholders in braces),
// and control characters, which the server refuses in a pattern.
// eslint-disable-next-line no-control-regex
const NOT_WRITABLE = /[*{}\u0000-\u001f\u007f]/;

interface Span {
  start: number;
  end: number;
}

interface Marker {
  /** Where the marker word starts */
  start: number;
  season: Span | null;
  episode: Span;
}

interface ParsedTitle {
  title: string;
  /** The text before the marker, whitespace collapsed */
  name: string;
  /** Where the name ends in the title */
  nameEnd: number;
  marker: Marker;
}

interface Entry {
  title: string;
  groupKey: string;
  displayName: string;
  /** The pattern text up to {episode}, as this title writes it */
  template: string;
  episodeEnd: number;
  seasonInTitle: boolean;
}

const collapse = (text: string): string => text.replace(/\s+/g, ' ');
const keyOf = (text: string): string => collapse(text).trim().toLowerCase();
/** A name as series and shows are compared: ignoring case and repeated whitespace. */
export const seriesNameKey = keyOf;

function findSeasonMarker(title: string): Marker | null {
  const match = SEASON_MARKER.exec(title);
  if (!match) return null;
  const [, before, seasonWord, season, between, episodeWord, episode] = match;
  const start = match.index + before.length;
  const seasonStart = start + seasonWord.length;
  const episodeStart = seasonStart + season.length + between.length + episodeWord.length;
  return {
    start,
    season: { start: seasonStart, end: seasonStart + season.length },
    episode: { start: episodeStart, end: episodeStart + episode.length },
  };
}

function findEpisodeMarker(title: string, pattern: RegExp): Marker | null {
  const match = pattern.exec(title);
  if (!match) return null;
  const [, before, word, episode] = match;
  const start = match.index + before.length;
  const episodeStart = start + word.length;
  return { start, season: null, episode: { start: episodeStart, end: episodeStart + episode.length } };
}

/** The first marker in the title by position; at the same position, the earlier form. */
function findMarker(title: string): Marker | null {
  const candidates = [findSeasonMarker(title), ...EPISODE_MARKERS.map((pattern) => findEpisodeMarker(title, pattern))];
  let first: Marker | null = null;
  for (const candidate of candidates) {
    if (candidate && (!first || candidate.start < first.start)) first = candidate;
  }
  return first;
}

function parseTitle(title: string): ParsedTitle | null {
  const marker = findMarker(title);
  if (!marker) return null;
  const nameEnd = title.slice(0, marker.start).replace(NAME_END, '').length;
  const name = collapse(title.slice(0, nameEnd)).trim();
  return name ? { title, name, nameEnd, marker } : null;
}

interface NameSeason {
  baseKey: string;
  base: string;
  value: number;
  span: Span;
}

/** A name's trailing number as a season, or null. */
function nameSeason(parsed: ParsedTitle): NameSeason | null {
  if (parsed.marker.season) return null;
  const match = NAME_NUMBER.exec(parsed.name);
  if (!match || !ENDS_IN_LETTER.test(match[1])) return null;
  const value = Number(match[2]);
  if (value > MAX_SEASON) return null;
  const end = parsed.nameEnd;
  return {
    baseKey: keyOf(match[1]),
    base: match[1].trim(),
    value,
    span: { start: end - match[2].length, end },
  };
}

/** Bases whose names occur with at least two different season numbers. */
function seasonBases(parsedTitles: ParsedTitle[]): Set<string> {
  const numbers = new Map<string, Set<number>>();
  for (const parsed of parsedTitles) {
    const season = nameSeason(parsed);
    if (!season) continue;
    const values = numbers.get(season.baseKey) ?? new Set<number>();
    values.add(season.value);
    numbers.set(season.baseKey, values);
  }
  return new Set([...numbers].filter(([, values]) => values.size >= MIN_SEASONS).map(([baseKey]) => baseKey));
}

/** The literal pieces of a title around its numbers, or null when the simple syntax can't write one. */
function templateOf(title: string, season: Span | null, episode: Span): string | null {
  const pieces = season
    ? [title.slice(0, season.start), title.slice(season.end, episode.start)]
    : [title.slice(0, episode.start)];
  const literals = pieces.map((piece, index) => (index === 0 ? collapse(piece).trimStart() : collapse(piece)));
  if (literals.some((literal) => NOT_WRITABLE.test(literal))) return null;
  return season ? `${literals[0]}{season}${literals[1]}{episode}` : `${literals[0]}{episode}`;
}

function toEntry(parsed: ParsedTitle, bases: Set<string>): Entry | null {
  const { title, marker } = parsed;
  const season = nameSeason(parsed);
  const merged = season && bases.has(season.baseKey) ? season : null;
  const seasonSpan = marker.season ?? merged?.span ?? null;
  const template = templateOf(title, seasonSpan, marker.episode);
  if (!template) return null;
  return {
    title,
    groupKey: merged ? `season:${merged.baseKey}` : `name:${keyOf(parsed.name)}`,
    displayName: merged ? merged.base : parsed.name,
    template,
    episodeEnd: marker.episode.end,
    seasonInTitle: seasonSpan !== null,
  };
}

/** The value occurring most often; at a tie, the first. */
function mostFrequent(values: string[]): string {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best = values[0];
  for (const value of values) if ((counts.get(value) ?? 0) > (counts.get(best) ?? 0)) best = value;
  return best;
}

/** The separator before an episode title, written with single spaces, or null when the titles don't agree. */
function sharedTail(entries: Entry[]): string | null {
  let shared: string | null = null;
  for (const entry of entries) {
    const match = TAIL.exec(entry.title.slice(entry.episodeEnd));
    if (!match) return null;
    const [, lead, separator, trail] = match;
    const tail = `${lead ? ' ' : ''}${separator}${trail ? ' ' : ''}`;
    if (shared !== null && tail !== shared) return null;
    shared = tail;
  }
  return shared;
}

function suggestionOf(group: Entry[]): SeriesSuggestion | null {
  const templateKey = mostFrequent(group.map((entry) => entry.template.toLowerCase()));
  const members = group.filter((entry) => entry.template.toLowerCase() === templateKey);
  if (members.length < MIN_TITLES) return null;
  const tail = sharedTail(members);
  const pattern = `^${mostFrequent(members.map((entry) => entry.template))}${tail === null ? '' : `${tail}{title}`}`;
  if (pattern.length > MAX_PATTERN_LENGTH) return null;
  return {
    name: mostFrequent(members.map((entry) => entry.displayName)),
    count: members.length,
    example: members[0].title,
    pattern,
    seasonSource: members[0].seasonInTitle ? 'title' : 'fixed',
  };
}

/** Series in the titles, the largest first, then by name. */
export function detectSeries(titles: string[]): SeriesSuggestion[] {
  const parsedTitles = titles.map(parseTitle).filter((parsed): parsed is ParsedTitle => parsed !== null);
  const bases = seasonBases(parsedTitles);
  const groups = new Map<string, Entry[]>();
  for (const parsed of parsedTitles) {
    const entry = toEntry(parsed, bases);
    if (!entry) continue;
    const group = groups.get(entry.groupKey);
    if (group) group.push(entry);
    else groups.set(entry.groupKey, [entry]);
  }
  return [...groups.values()]
    .map(suggestionOf)
    .filter((suggestion): suggestion is SeriesSuggestion => suggestion !== null)
    .sort((a, b) => b.count - a.count || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}
