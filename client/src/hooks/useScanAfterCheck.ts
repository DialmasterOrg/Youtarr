import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import type {
  LibraryCheckResponse, LibraryCheckServerReport, LibraryScanAnswer, MediaServerType,
} from '../types/libraryCheck';
import type { ReorganizeLibraryEdit, ReorganizeRun } from '../types/reorganize';
import { SERVER_ORDER, holdingLibraries, isOverlapIssue, reportFor } from '../utils/libraryAttention';
import { folderKey } from '../utils/libraryLayouts';
import { describeRequestError } from '../utils/requestError';
import { SCAN_REQUEST_FAILED } from '../components/shared/LibraryCheck/scanText';

const PLEX: MediaServerType = 'plex';

/**
 * The scan after a library step. The library check only reads the servers, so
 * when a check the user started from a step finds that step done on a server,
 * the client asks that server to scan (POST /api/library-folders/scan), once
 * per server and transition, and keeps the answers while it stays mounted.
 */

/** One scan request: the folders that turned OK on a server, and the keys its answer is shown under. */
export interface ScanTarget {
  serverType: MediaServerType;
  folders: string[];
  keys: string[];
  /**
   * Plex only: the libraries to refresh, since a folder's mapped library can be set only after the check
   * (a new TV shows folder) and the folder alone would refresh the default library
   */
  libraryIds?: string[];
}

interface Found {
  serverType: MediaServerType;
  folders: string[];
  key: string;
  libraryIds: string[];
}

export const folderScanKey = (folder: string, serverType: MediaServerType): string => `${serverType}:${folderKey(folder)}`;
export const editScanKey = (edit: Pick<ReorganizeLibraryEdit, 'serverType' | 'libraryId'>): string => `${edit.serverType}:${edit.libraryId}`;

// The server holds the folder, and no library around it overlaps or hides it.
const holdsCleanly = (report: LibraryCheckServerReport): boolean => (report.status === 'ok' || report.status === 'warning')
  && !report.issues.some((issue) => isOverlapIssue(issue.code));

// The server answered, and a library step is still to do there.
const awaitsStep = (report: LibraryCheckServerReport): boolean => report.status !== 'unreachable' && !holdsCleanly(report);

const reportOf = (data: LibraryCheckResponse | null, folder: string, serverType: MediaServerType) =>
  reportFor(data, folder)?.servers.find((entry) => entry.serverType === serverType) ?? null;

function groupByServer(found: Found[]): ScanTarget[] {
  return SERVER_ORDER.flatMap((serverType) => {
    const mine = found.filter((entry) => entry.serverType === serverType);
    if (mine.length === 0) return [];
    const folders = new Map<string, string>();
    mine.flatMap((entry) => entry.folders).forEach((name) => {
      if (!folders.has(folderKey(name))) folders.set(folderKey(name), name);
    });
    const target: ScanTarget = { serverType, folders: [...folders.values()], keys: mine.map((entry) => entry.key) };
    const libraryIds = [...new Set(mine.flatMap((entry) => entry.libraryIds))];
    return [libraryIds.length > 0 ? { ...target, libraryIds } : target];
  });
}

/**
 * Per server, the folders a check turned OK: in the earlier answer the server answered for the folder and did not
 * hold it, or held it with an overlap or nested-library issue; now it holds it without one. No earlier answer, or an
 * unreachable or missing server in it, is no transition. On Plex, the libraries the new answer shows holding it too.
 */
export function foldersTurnedOk(before: LibraryCheckResponse | null, after: LibraryCheckResponse): ScanTarget[] {
  const found = after.folders.flatMap((folder) => folder.servers
    .filter((now) => {
      const earlier = reportOf(before, folder.name, now.serverType);
      return earlier !== null && awaitsStep(earlier) && holdsCleanly(now);
    })
    .map((now): Found => ({
      serverType: now.serverType,
      folders: [folder.name],
      key: folderScanKey(folder.name, now.serverType),
      libraryIds: now.serverType === PLEX ? holdingLibraries(now).map((library) => library.id) : [],
    })));
  return groupByServer(found);
}

/** Per server, the Videos folders of a move's library edits that went from To do to Done; on Plex, the edited libraries too. */
export function editsTurnedDone(before: ReorganizeLibraryEdit[], after: ReorganizeLibraryEdit[], target: string): ScanTarget[] {
  const found = after
    .filter((edit) => edit.state === 'done'
      && before.some((earlier) => editScanKey(earlier) === editScanKey(edit) && earlier.state === 'todo'))
    .map((edit): Found => ({
      serverType: edit.serverType,
      folders: edit.videosFolders.length > 0 ? edit.videosFolders : [target],
      key: editScanKey(edit),
      libraryIds: edit.serverType === PLEX && edit.libraryId ? [edit.libraryId] : [],
    }));
  return groupByServer(found);
}

async function askToScan(token: string | null, { serverType, folders, libraryIds }: ScanTarget): Promise<LibraryScanAnswer> {
  const body = libraryIds ? { serverType, folders, libraryIds } : { serverType, folders };
  try {
    const response = await axios.post<LibraryScanAnswer>('/api/library-folders/scan', body, {
      headers: { 'x-access-token': token },
    });
    return response.data;
  } catch (err: unknown) {
    console.error('Failed to ask a media server to scan:', describeRequestError(err));
    return { serverType, ok: false, error: SCAN_REQUEST_FAILED };
  }
}

/** Sends scan requests and keeps their answers by key while mounted. */
function useScanAnswers(token: string | null) {
  const [answers, setAnswers] = useState<Record<string, LibraryScanAnswer>>({});
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const requestScans = useCallback(async (targets: ScanTarget[]) => {
    await Promise.all(targets.map(async (target) => {
      const answer = await askToScan(token, target);
      if (!mounted.current) return;
      setAnswers((current) => ({ ...current, ...Object.fromEntries(target.keys.map((key) => [key, answer])) }));
    }));
  }, [token]);

  return { answers, requestScans };
}

export interface StepCheck {
  data: LibraryCheckResponse | null;
  /** Resolves with this check's answer, or null when it failed or a newer check overtook it */
  refetch: () => Promise<LibraryCheckResponse | null>;
}

export interface UseScanAfterCheckResult {
  /** Check again from a library step; a folder that turns OK there has its server asked to scan. Resolves whether the check answered */
  checkFromStep: () => Promise<boolean>;
  /** The answer for a folder on a server, while the check still shows the folder held there */
  scanFor: (folder: string, serverType: MediaServerType) => LibraryScanAnswer | null;
}

/** For the library check controls of a step: Library folders, Add folder step 2, Channel Settings > TV Show. */
export function useScanAfterCheck(token: string | null, check: StepCheck): UseScanAfterCheckResult {
  const { answers, requestScans } = useScanAnswers(token);
  // The answer shown when a step's check starts; set at once to that check's answer, so a second
  // click before the next render does not see the same transition again.
  const shown = useRef(check.data);
  useEffect(() => {
    shown.current = check.data;
  }, [check.data]);
  const { refetch } = check;

  const checkFromStep = useCallback(async (): Promise<boolean> => {
    const before = shown.current;
    const after = await refetch();
    if (!after) return false;
    shown.current = after;
    const targets = foldersTurnedOk(before, after);
    if (targets.length > 0) await requestScans(targets);
    return true;
  }, [refetch, requestScans]);

  const scanFor = useCallback((folder: string, serverType: MediaServerType): LibraryScanAnswer | null => {
    const answer = answers[folderScanKey(folder, serverType)];
    if (!answer) return null;
    const report = reportOf(check.data, folder, serverType);
    return report && holdsCleanly(report) ? answer : null;
  }, [answers, check.data]);

  return { checkFromStep, scanFor };
}

export interface UseScanAfterRunCheckResult {
  /** Read the move again; an edit that turns Done has its server asked to scan. Resolves whether the run could be read */
  checkAgain: () => Promise<boolean>;
  scanForEdit: (edit: Pick<ReorganizeLibraryEdit, 'serverType' | 'libraryId'>) => LibraryScanAnswer | null;
}

/** For Check again in a main folder move's result. */
export function useScanAfterRunCheck(
  token: string | null,
  run: ReorganizeRun | null,
  refetch: () => Promise<ReorganizeRun | null>
): UseScanAfterRunCheckResult {
  const { answers, requestScans } = useScanAnswers(token);
  const shown = useRef(run);
  useEffect(() => {
    shown.current = run;
  }, [run]);

  const checkAgain = useCallback(async (): Promise<boolean> => {
    const before = shown.current;
    const after = await refetch();
    if (!after) return false;
    if (!before) return true;
    shown.current = after;
    const targets = editsTurnedDone(before.libraryEdits ?? [], after.libraryEdits ?? [], after.detail.target ?? '');
    if (targets.length > 0) await requestScans(targets);
    return true;
  }, [refetch, requestScans]);

  const scanForEdit = useCallback(
    (edit: Pick<ReorganizeLibraryEdit, 'serverType' | 'libraryId'>) => answers[editScanKey(edit)] ?? null,
    [answers]
  );

  return { checkAgain, scanForEdit };
}
