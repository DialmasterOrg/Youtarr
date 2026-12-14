import { GLOBAL_DEFAULT_SENTINEL, ROOT_SENTINEL } from './channelHelpers';
import { stripSubfolderPrefix } from './subfolderDisplay';

// Folder names that differ only in case or accents are one folder, as on the server (folderKey).
const normalize = (value: string): string => value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * The listed TV folder a clean folder value (no __ prefix) names, in the list's spelling
 * without the prefix, or null.
 */
export function tvSubfolderMatch(value: string | null | undefined, tvSubfolders: string[]): string | null {
  if (!value || value === GLOBAL_DEFAULT_SENTINEL || value === ROOT_SENTINEL) return null;
  const wanted = normalize(value);
  if (!wanted) return null;
  const match = tvSubfolders.find((folder) => normalize(stripSubfolderPrefix(folder)) === wanted);
  return match === undefined ? null : stripSubfolderPrefix(match);
}

/** Whether a clean folder value (no __ prefix) is one of the __-prefixed TV folders. */
export function isTvSubfolder(value: string | null | undefined, tvSubfolders: string[]): boolean {
  return tvSubfolderMatch(value, tvSubfolders) !== null;
}
