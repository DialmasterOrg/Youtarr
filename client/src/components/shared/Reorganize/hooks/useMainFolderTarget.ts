import { useEffect, useMemo, useState } from 'react';
import type { ReorganizeChange, ReorganizePreview } from '../../../../types/reorganize';
import { folderKey } from '../../../../utils/libraryLayouts';

/** How long typing in the Videos folder name field rests before the review is read again for it. */
export const TARGET_PREVIEW_DEBOUNCE_MS = 500;

export interface UseMainFolderTargetResult {
  /** The change to preview: the main folder move with the typed Videos folder, else the change as given */
  change: ReorganizeChange | null;
  /** The field: shown once the first preview named the server's choice */
  shown: boolean;
  value: string;
  setValue: (value: string) => void;
  /** The Videos folder the helper names: the typed name, else the server's choice */
  folderName: string;
  /** The change sends a Videos folder name of the user's (a refusal of the preview is about it) */
  named: boolean;
  /** Typing has not rested yet: the review on screen is for an earlier name */
  pending: boolean;
  /** Learns the server's choice from the first preview; call on every render with the current preview */
  learn: (preview: ReorganizePreview | null) => void;
}

/**
 * The Videos folder name of a main folder move's review: starts as the server's choice, and a typed name goes to the
 * server as the change's `target` once typing rests. The server's own choice, or an empty field, sends no target.
 */
export function useMainFolderTarget(change: ReorganizeChange | null, open: boolean): UseMainFolderTargetResult {
  const mainFolder = change?.kind === 'mainFolder' ? change : null;
  // null: untouched
  const [typed, setTyped] = useState<string | null>(null);
  const [rested, setRested] = useState<string | null>(null);
  const [serverChoice, setServerChoice] = useState<string | null>(null);

  // A new review starts from the server's choice again.
  const reviewKey = open && mainFolder ? JSON.stringify(mainFolder) : null;
  const [keyed, setKeyed] = useState(reviewKey);
  if (keyed !== reviewKey) {
    setKeyed(reviewKey);
    setTyped(null);
    setRested(null);
    setServerChoice(null);
  }

  useEffect(() => {
    if (typed === rested) return undefined;
    const timer = setTimeout(() => setRested(typed), TARGET_PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [typed, rested]);

  const trimmed = rested?.trim() ?? '';
  const target = trimmed && !(serverChoice !== null && folderKey(trimmed) === folderKey(serverChoice)) ? trimmed : null;
  const previewChange = useMemo<ReorganizeChange | null>(
    () => (mainFolder && target ? { ...mainFolder, target } : change),
    [change, mainFolder, target],
  );

  const learn = (preview: ReorganizePreview | null) => {
    if (serverChoice !== null || target !== null || preview?.kind !== 'mainFolder') return;
    setServerChoice(preview.mainFolder.target);
  };

  const value = typed ?? serverChoice ?? '';
  return {
    change: previewChange,
    shown: Boolean(mainFolder) && serverChoice !== null,
    value,
    setValue: setTyped,
    folderName: value.trim() || serverChoice || '',
    named: target !== null,
    pending: Boolean(mainFolder) && typed !== rested,
    learn,
  };
}
