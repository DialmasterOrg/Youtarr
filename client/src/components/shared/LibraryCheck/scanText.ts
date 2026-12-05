import type { LibraryScanAnswer, MediaServerType } from '../../../types/libraryCheck';
import { SERVER_NAMES } from '../../../utils/libraryAttention';
import { SCAN_STEPS } from './serverMenus';

/**
 * The scan after a library step, one sentence per moment: the hint under the
 * step before any check, and the answer once a check found the step done and
 * Youtarr asked the server to scan. The media server docs quote these.
 */

/** The reason shown when the scan request itself failed (network, 4xx, 5xx). */
export const SCAN_REQUEST_FAILED = 'request failed';

/** Under a library step, before any check. */
export function scanHintLine(serverType: MediaServerType): string {
  return `If videos do not show up in ${SERVER_NAMES[serverType]} afterwards: ${SCAN_STEPS[serverType]}.`;
}

/** The scan request went through. */
export function scanAskedLine(serverType: MediaServerType): string {
  return `Youtarr asked ${SERVER_NAMES[serverType]} to scan. If videos do not show up: ${SCAN_STEPS[serverType]}.`;
}

/** The scan request did not go through; a move's result says the same. */
export function scanFailedLine(serverType: MediaServerType, reason: string | null): string {
  return `Youtarr could not ask ${SERVER_NAMES[serverType]} to scan (${reason ?? SCAN_REQUEST_FAILED}). Your step: ${SCAN_STEPS[serverType]}.`;
}

export function scanAnswerLine(answer: LibraryScanAnswer): string {
  return answer.ok ? scanAskedLine(answer.serverType) : scanFailedLine(answer.serverType, answer.error);
}
