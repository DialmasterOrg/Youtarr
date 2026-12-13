import type { ReorganizeScan } from '../../../types/reorganize';
import { joinNames } from '../../../utils/libraryAttention';
import { scanLine, serverName } from './reorganizeText';

/** The words of a main folder move's steps per media server, in its result and its review. */

export const STEP_ONE_TITLE = '1. Re-point your existing library';
export const STEP_TWO_TITLE = '2. Add a TV shows library';
export const SCAN_HINT_TOGGLE = 'Videos not showing up?';
export const CHECK_AGAIN_CAPTION = 'Asks your media servers whether these steps are done.';
export const ALL_DONE_LINE = 'All done. Next: switch a channel to TV show in Channel Settings > TV Show.';
/** Check again's label while it runs, as Add folder's Check now and the page's Check media servers. */
export const CHECKING_LABEL = 'Checking...';
/** A Check again that could not read the run or the servers: the check status line's own sentence. */
export const LATEST_CHECK_FAILED = 'The latest check failed.';
/** The review's line while the media servers are checked, also the result's before any server is known. */
export const CHECKING_SERVERS_LINE = 'Checking your media servers...';

/** Under Your steps: the one server by name, else each. */
export function stepsIntro(serverNames: string[]): string {
  const where = serverNames.length === 1 ? serverNames[0] : 'each media server';
  return `Two things to do on ${where}. Youtarr cannot change your libraries for you.`;
}

/** Step 1 on a server with no library on the whole downloads folder. */
export function nothingToChangeLine(server: string): string {
  return `Nothing to change: no library on ${server} shows your whole downloads folder.`;
}

/** One line for every server asked to scan, in the run's order; each failed request keeps its own line after it. */
export function scanLines(scans: ReorganizeScan[]): string[] {
  const asked = scans.filter((scan) => scan.ok);
  const lines = asked.length > 1 ? [`Youtarr asked ${joinNames(asked.map((scan) => serverName(scan.serverType)))} to scan.`] : asked.map(scanLine);
  return [...lines, ...scans.filter((scan) => !scan.ok).map(scanLine)];
}
