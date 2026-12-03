import { GLOBAL_DEFAULT_SENTINEL, ROOT_SENTINEL } from './channelHelpers';
import { stripSubfolderPrefix } from './subfolderDisplay';

const normalize = (value: string): string => value.trim().toLowerCase();

/** Whether a clean folder value (no __ prefix) is one of the __-prefixed TV folders. */
export function isTvSubfolder(value: string | null | undefined, tvSubfolders: string[]): boolean {
  if (!value || value === GLOBAL_DEFAULT_SENTINEL || value === ROOT_SENTINEL) return false;
  const wanted = normalize(value);
  if (!wanted) return false;
  return tvSubfolders.some((folder) => normalize(stripSubfolderPrefix(folder)) === wanted);
}
