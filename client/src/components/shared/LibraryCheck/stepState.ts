import type { LibraryCheckServerReport } from '../../../types/libraryCheck';
import { issueCountWord, listedIssues } from '../../../utils/libraryAttention';

/**
 * A media server step's state: what the user still has to do, what a check found done, what it found with issues,
 * and what could not be checked.
 */
export type StepState = 'todo' | 'done' | 'issues' | 'unknown';

export interface StepStatus {
  state: StepState;
  /** How many issues, for the issues state */
  issues: number;
}

export const STEP_STATE_LABELS: Record<Exclude<StepState, 'issues'>, string> = {
  todo: 'To do',
  done: 'Done',
  unknown: 'Could not check',
};

const status = (state: StepState, issues = 0): StepStatus => ({ state, issues });

/** The folder's own TV library is there: a TV-type library on the folder itself (one a root library hides counts). */
export function tvLibraryFound(report: LibraryCheckServerReport): boolean {
  return report.status !== 'unreachable'
    && report.libraries.some((library) => library.relation === 'exact' && library.type === 'tv');
}

/**
 * A TV shows folder's own library on one server: Done only when found with no issue; found with issues reads their
 * count (a root library hiding it is one); a library of another type on the folder, or none, is To do; a server not
 * asked is Could not check; null while the first check runs.
 */
export function tvLibraryState(report: LibraryCheckServerReport | null, checking: boolean): StepStatus | null {
  if (!report) return checking ? null : status('unknown');
  if (report.status === 'unreachable') return status('unknown');
  if (!tvLibraryFound(report)) return status('todo');
  const issues = listedIssues(report).length;
  // A found library with no listed issue is shown by the server: a root library hiding it is always a listed issue.
  return issues > 0 ? status('issues', issues) : status('done');
}

/** Several steps read as one: To do when any is, then still checking, then issues (counted), then Could not check; else Done. */
export function combinedState(statuses: Array<StepStatus | null>): StepStatus | null {
  if (statuses.some((entry) => entry?.state === 'todo')) return status('todo');
  if (statuses.includes(null)) return null;
  const issues = statuses.reduce((sum, entry) => sum + (entry?.state === 'issues' ? entry.issues : 0), 0);
  if (issues > 0) return status('issues', issues);
  if (statuses.some((entry) => entry?.state === 'unknown')) return status('unknown');
  return status('done');
}

/** "To do", "Done", "Could not check", or "1 issue" / "2 issues" (the Library folders page's words). */
export function stepLabel(step: StepStatus): string {
  return step.state === 'issues' ? issueCountWord(step.issues) : STEP_STATE_LABELS[step.state];
}

/** "Plex - To do", "Plex - 1 issue"; the name alone while a step still checks. */
export function serverTabLabel(name: string, step: StepStatus | null): string {
  return step ? `${name} - ${stepLabel(step)}` : name;
}

/** A library edit's own state as a step. */
export const editStatus = (state: Exclude<StepState, 'issues'>): StepStatus => status(state);
