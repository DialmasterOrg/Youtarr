import { useEffect, useLayoutEffect, useRef } from 'react';
import { EditablePattern } from './useTitleShowForm';

// A placeholder in a regular expression is its named group, as the simple syntax compiles it
// (server/modules/tvShows/patternCompiler.js compileSimple): numbers [0-9]+, a title lazy when
// more pattern text follows, else greedy to the end.
const NUMBER_GROUP = '[0-9]+';
const REGEX_GROUPS: Record<string, { name: string; last: string; inner: string }> = {
  '{episode}': { name: 'episode', last: NUMBER_GROUP, inner: NUMBER_GROUP },
  '{season}': { name: 'season', last: NUMBER_GROUP, inner: NUMBER_GROUP },
  '{title}': { name: 'title', last: '.+', inner: '.+?' },
};

function regexGroup(placeholder: string, last: boolean): string {
  const group = REGEX_GROUPS[placeholder];
  if (!group) return placeholder;
  return `(?P<${group.name}>${last ? group.last : group.inner})`;
}

/**
 * Inserting a placeholder into the pattern field that had focus last (the first one when none had, after
 * the editor opens and after reset), at its cursor or over its selection; focus goes back to that field
 * with the cursor after the insert. The editor reports removed and moved patterns, so the target stays
 * the same pattern (the first, when that one is removed).
 */
export function usePatternInsert(
  open: boolean,
  patterns: EditablePattern[],
  setPattern: (position: number, pattern: EditablePattern) => void,
) {
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  const lastFocused = useRef(0);
  const caret = useRef<{ index: number; position: number } | null>(null);

  useEffect(() => {
    if (open) lastFocused.current = 0;
  }, [open]);

  // After the inserted text is on screen: a cursor set before would be moved to the end by the new value.
  useLayoutEffect(() => {
    const pending = caret.current;
    if (!pending) return;
    caret.current = null;
    const input = inputs.current[pending.index];
    input?.focus();
    input?.setSelectionRange(pending.position, pending.position);
  }, [patterns]);

  const inputRef = (index: number) => (input: HTMLInputElement | null) => {
    inputs.current[index] = input;
  };
  const onFocus = (index: number) => () => {
    lastFocused.current = index;
  };
  const reset = () => {
    lastFocused.current = 0;
  };
  const removed = (index: number) => {
    if (lastFocused.current === index) lastFocused.current = 0;
    else if (lastFocused.current > index) lastFocused.current -= 1;
  };
  const moved = (from: number, to: number) => {
    const last = lastFocused.current;
    if (last === from) lastFocused.current = to;
    else if (from < last && last <= to) lastFocused.current = last - 1;
    else if (to <= last && last < from) lastFocused.current = last + 1;
  };

  const insert = (placeholder: string) => {
    // removed() and reset keep the index in range; with every pattern removed there is nothing to insert into.
    const index = lastFocused.current;
    const pattern = patterns[index];
    if (!pattern) return;
    const input = inputs.current[index];
    const start = input?.selectionStart ?? pattern.text.length;
    const end = input?.selectionEnd ?? start;
    const regex = pattern.kind === 'regex';
    // The server trims the text, so a group followed only by whitespace ends the pattern.
    const inserted = regex ? regexGroup(placeholder, !pattern.text.slice(end).trim()) : placeholder;
    const text = pattern.text.slice(0, start) + inserted + pattern.text.slice(end);
    caret.current = { index, position: start + inserted.length };
    // As typing does: an edited simple text forgets the saved regex it could go back to.
    setPattern(index, regex ? { ...pattern, text } : { ...pattern, text, regexText: undefined });
  };

  return { inputRef, onFocus, insert, reset, removed, moved };
}

export default usePatternInsert;
