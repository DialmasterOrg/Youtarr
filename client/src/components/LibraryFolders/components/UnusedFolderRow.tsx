import React, { useEffect, useId, useRef } from 'react';
import { ChevronRight, Trash2 } from '../../../lib/icons';
import { Button, IconButton } from '../../ui';
import { cn } from '../../../lib/cn';
import type { LibraryFolder } from '../../../types/tvShows';
import type { ServerStatus } from '../../../utils/libraryAttention';
import { libraryFolderLabel } from '../../../utils/libraryLayouts';
import { useLibraryPage } from '../LibraryFoldersContext';
import { deleteReasons, layoutName, SEP } from '../folderText';
import { SELECTED_ROW } from './FolderRow';
import { StatusCell, StatusLine } from './StatusCell';

export interface UnusedFolderRowProps {
  folder: LibraryFolder;
  selected: boolean;
  /** Each server's status, given for a TV shows folder only: it needs its library before anything downloads */
  statuses?: ServerStatus[];
  /** Status cells in the shelf's right-hand column; else the status line under the name */
  wide?: boolean;
  autoFocus?: boolean;
  onFocused?: () => void;
  onSelect: (name: string) => void;
}

/** An empty folder nothing downloads to: muted, last in its shelf, with Delete (UI 5.6.2). */
export function UnusedFolderRow({
  folder, selected, statuses = [], wide = false, autoFocus = false, onFocused, onSelect,
}: UnusedFolderRowProps) {
  const { phone, twoColumn, openDelete } = useLibraryPage();
  const ref = useRef<HTMLButtonElement>(null);
  const reasonId = useId();
  useEffect(() => {
    if (!autoFocus) return;
    ref.current?.focus();
    onFocused?.();
  }, [autoFocus, onFocused]);
  const label = libraryFolderLabel(folder.name);
  const reason = deleteReasons(folder)[0] ?? null;
  // Wide: the cells sit above Delete, so they stay under the shelf's column labels like a FolderRow's.
  const cells = wide && statuses.length > 0;
  const deleteButton = phone ? (
    <IconButton
      color="error"
      aria-label={`Delete ${label}`}
      aria-describedby={reason ? reasonId : undefined}
      onClick={() => openDelete(folder)}
      className="h-11 w-11 border border-border p-0 [&>svg]:!h-[18px] [&>svg]:!w-[18px]"
    >
      <Trash2 size={18} aria-hidden="true" data-testid="delete-icon" className="!h-[18px] !w-[18px]" />
    </IconButton>
  ) : (
    <Button
      variant="outlined"
      color="error"
      size="sm"
      aria-label={`Delete ${label}`}
      aria-describedby={reason ? reasonId : undefined}
      onClick={() => openDelete(folder)}
      startIcon={<Trash2 size={14} aria-hidden="true" />}
      className="h-[30px]"
    >
      Delete
    </Button>
  );
  return (
    <div className={cn('relative flex items-center border-t border-border', selected && SELECTED_ROW)}>
      <button
        ref={ref}
        type="button"
        onClick={() => onSelect(folder.name)}
        aria-current={selected ? 'true' : undefined}
        aria-controls={twoColumn ? 'library-inspector' : undefined}
        className={cn(
          'grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-y-[3px] pb-2.5 pl-3.5 pr-3 pt-[9px] text-left text-muted-foreground',
          !selected && 'hover:bg-muted/40',
          phone && 'min-h-[52px]'
        )}
      >
        <span className={cn('truncate text-sm font-semibold', selected && 'text-primary')}>{label}</span>
        <span className="text-[12.5px]">
          {phone ? `${layoutName(folder.layout)}${SEP}Empty` : `Unused${SEP}Empty`}
          {!phone && reason ? <>{SEP}<span id={reasonId}>{reason}</span></> : null}
        </span>
        {phone && reason ? <span id={reasonId} className="text-[12.5px]">{reason}</span> : null}
        {!wide && statuses.length > 0 && <StatusLine statuses={statuses} />}
      </button>
      {cells ? (
        <span className="flex shrink-0 items-start gap-1.5 pb-2.5 pr-3 pt-[9px]">
          <span className="flex flex-col items-end gap-1.5">
            <span className="flex gap-1.5">{statuses.map((status) => <StatusCell key={status.serverType} status={status} />)}</span>
            {deleteButton}
          </span>
          {/* The same pointer slot a FolderRow keeps, so the cells stay under their column labels. */}
          {twoColumn && (selected
            ? <ChevronRight size={18} aria-hidden="true" data-testid="row-pointer" className="shrink-0 text-primary" />
            : <span aria-hidden="true" className="w-[18px] shrink-0" />)}
        </span>
      ) : (
        <span className="flex shrink-0 items-center gap-1 pr-3">
          {deleteButton}
          {twoColumn && selected && <ChevronRight size={18} aria-hidden="true" data-testid="row-pointer" className="-mr-2 text-primary" />}
        </span>
      )}
    </div>
  );
}
