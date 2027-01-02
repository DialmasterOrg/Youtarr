import React from 'react';
import { Chip } from '../ui';
import { useLibraryFolders } from '../../hooks/useLibraryFolders';
import { useLibraryCheck } from '../../hooks/useLibraryCheck';
import { buildAttention } from '../../utils/libraryAttention';

/** How many things need attention in the library folders; null until known. Requests nothing when disabled. */
export function useLibraryAttentionCount(token: string | null, enabled: boolean): number | null {
  const { folders, loaded } = useLibraryFolders(enabled ? token : null, { include: ['usage'] });
  const check = useLibraryCheck(token, { enabled });
  if (!enabled || !loaded || !check.data) return null;
  return buildAttention(folders, check, check.data.servers.map((server) => server.serverType)).length;
}

export function LibraryAttentionBadge({ count }: { count: number | null }) {
  if (!count) return null;
  return (
    <Chip
      label={count === 1 ? '1 needs attention' : `${count} need attention`}
      size="small"
      variant="outlined"
      color="warning"
    />
  );
}

export default LibraryAttentionBadge;
