import React, { useState } from 'react';
import { Film, MoreHorizontal, Star, Trash2, Tv } from '../../../lib/icons';
import { Button, Menu, MenuItem } from '../../ui';
import { cn } from '../../../lib/cn';
import type { LibraryFolder } from '../../../types/tvShows';
import { libraryFolderLabel } from '../../../utils/libraryLayouts';
import { COPY_FAILED_MESSAGE, copyText } from '../../../utils/copyText';
import { useLibraryPage } from '../LibraryFoldersContext';
import { SEP, filesSummary, layoutName } from '../folderText';
import { joinServerPath } from '../../shared/LibraryCheck/libraryTypes';

export interface InspectorHeaderProps {
  folder: LibraryFolder;
  headingRef: React.Ref<HTMLHeadingElement>;
  /** h1 on a detail screen, h2 in the two-column inspector */
  asPageTitle: boolean;
}

/**
 * Kind, name, path, type and on-disk count, and the overflow menu with Delete (UI 5.7.1, 6.3). Its tint matches the
 * selected row's, so the panel reads as that row's detail.
 */
export function InspectorHeader({ folder, headingRef, asPageTitle }: InspectorHeaderProps) {
  const page = useLibraryPage();
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const label = libraryFolderLabel(folder.name);
  const base = page.config.youtubeOutputDirectory || '';
  const fullPath = base ? joinServerPath(base, folder.name) : (folder.name ? `__${folder.name}` : 'the downloads folder');
  const Icon = folder.layout === 'tv' ? Tv : Film;
  const Heading = asPageTitle ? 'h1' : 'h2';

  const copyPath = async () => {
    setMenuAnchor(null);
    if (await copyText(fullPath)) page.notify('Copied');
    else page.notify(COPY_FAILED_MESSAGE, 'error');
  };

  // Every subfolder can open the delete dialog, which names whatever blocks the delete.
  const openDelete = () => {
    setMenuAnchor(null);
    page.openDelete(folder);
  };

  return (
    <div className="bg-primary/[0.07] px-4 pb-3.5 pt-3 motion-safe:animate-select-flash">
      <div className="flex items-center gap-2">
        <Icon size={14} aria-hidden="true" className="shrink-0 text-primary" />
        <span className="text-[11px] font-bold uppercase tracking-[.08em] text-primary">{folder.layout === 'tv' ? 'TV shows folder' : 'Videos folder'}</span>
        <span className="flex-1" />
        <Button variant="outlined" size="sm" aria-label={`More actions for ${label}`} aria-haspopup="menu" aria-expanded={Boolean(menuAnchor)}
          onClick={(event: React.MouseEvent<HTMLElement>) => setMenuAnchor(event.currentTarget)}
          className={page.phone ? 'h-11 w-11 shrink-0 p-0' : 'h-[30px] w-[30px] shrink-0 p-0'}>
          <MoreHorizontal size={16} aria-hidden="true" />
        </Button>
        <Menu open={Boolean(menuAnchor)} anchorEl={menuAnchor} onClose={() => setMenuAnchor(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
          <MenuItem onClick={() => { void copyPath(); }} className={page.phone ? 'min-h-[44px]' : undefined}>Copy full path</MenuItem>
          <MenuItem divider={Boolean(folder.name)} onClick={() => { setMenuAnchor(null); void page.check.refetch(); }} className={page.phone ? 'min-h-[44px]' : undefined}>
            Check media servers again
          </MenuItem>
          {folder.name && (
            <MenuItem onClick={openDelete} className={cn('text-destructive', page.phone && 'min-h-[44px]')}>
              <Trash2 size={14} aria-hidden="true" />Delete folder...
            </MenuItem>
          )}
        </Menu>
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-2">
        <Heading id="insp-title" ref={headingRef} tabIndex={-1}
          className={cn('font-display font-semibold [overflow-wrap:anywhere] focus:outline-none', asPageTitle ? 'text-[22px]' : 'text-xl')}>
          {label}
        </Heading>
        {folder.isDefault && (
          <span className="inline-flex items-center gap-1 rounded-ui border border-primary px-1.5 text-xs text-primary">
            <Star size={11} aria-hidden="true" />Default folder
          </span>
        )}
      </div>
      <p className="mt-0.5 font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">{fullPath}</p>
      <p className="mt-1.5 text-[12.5px]">Type: {layoutName(folder.layout)}{SEP}{filesSummary(folder) ?? 'Nothing on disk'}</p>
    </div>
  );
}
