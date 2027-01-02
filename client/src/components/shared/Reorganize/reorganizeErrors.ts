import type { ReorganizeChange } from '../../../types/reorganize';

const REORGANIZE_REQUIRED_CODE = 'REORGANIZE_REQUIRED';
const CONFLICT_STATUS = 409;
const FALLBACK_MESSAGE = 'This change moves downloaded videos. Review the move first.';

/** A save the server refused because it needs a move; `change` is what to review and start. */
export class ReorganizeRequiredError extends Error {
  readonly change: ReorganizeChange;

  constructor(message: string, change: ReorganizeChange) {
    super(message);
    this.name = 'ReorganizeRequiredError';
    this.change = change;
  }
}

interface RefusalBody {
  error?: unknown;
  code?: unknown;
  change?: unknown;
}

/** The ReorganizeRequiredError of a 409 REORGANIZE_REQUIRED request error, or null for anything else. */
export function toReorganizeRequired(err: unknown): ReorganizeRequiredError | null {
  const response = (err as { response?: { status?: unknown; data?: unknown } } | null | undefined)?.response;
  if (!response || response.status !== CONFLICT_STATUS) return null;
  const body = response.data as RefusalBody | null | undefined;
  if (!body || body.code !== REORGANIZE_REQUIRED_CODE || !body.change || typeof body.change !== 'object') return null;
  const message = typeof body.error === 'string' && body.error ? body.error : FALLBACK_MESSAGE;
  return new ReorganizeRequiredError(message, body.change as ReorganizeChange);
}
