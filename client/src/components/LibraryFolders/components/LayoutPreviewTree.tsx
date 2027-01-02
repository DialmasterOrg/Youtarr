import React from 'react';
import { Link } from 'react-router-dom';
import { Library } from '../../../lib/icons';
import { cn } from '../../../lib/cn';
import type { LibraryFolder, LibraryFolderDetail } from '../../../types/tvShows';
import { useLibraryPage } from '../LibraryFoldersContext';
import { exampleFrom, previewRows, readsAs } from '../layoutPreview';

const NOTE_OWN_LINE_AFTER = 26;

/** The folder's example tree, labelled as an example (UI 5.7.3). */
export function LayoutPreviewTree({ folder, example }: { folder: LibraryFolder; example: LibraryFolderDetail['example'] }) {
  const { config, phone } = useLibraryPage();
  const sample = exampleFrom(example);
  const baseName = (config.youtubeOutputDirectory || '').split(/[\\/]/).filter(Boolean).pop() || 'data';
  const rows = previewRows({
    folderName: folder.name, baseName, layout: folder.layout, example: sample, flat: Boolean(config.defaultSkipVideoFolder),
  });
  return (
    <div className="mt-2.5 rounded-ui border border-border bg-background">
      <p className="border-b border-border px-2.5 py-1.5 text-xs">Example structure, with {sample.channelName}</p>
      <ul aria-label="Example file structure" className={cn('flex flex-col gap-0.5 overflow-x-auto px-2.5 py-2 font-mono leading-[1.45]', phone ? 'text-[11px]' : 'text-[11.5px]')}>
        {rows.map((row, index) => (
          <li key={`${index}:${row.name}`} className={cn('flex flex-wrap items-baseline gap-x-2',
            row.kind === 'file' ? 'text-muted-foreground' : 'text-foreground', row.kind === 'media' && 'font-medium')}>
            <span className="whitespace-pre [overflow-wrap:anywhere]">{row.prefix}{row.name}</span>
            {row.note && (
              <span className={cn('font-sans text-[11px] font-normal text-muted-foreground', row.name.length > NOTE_OWN_LINE_AFTER && 'basis-full pl-[3ch]')}>
                {row.note}
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="flex items-start gap-1.5 border-t border-border px-2.5 py-2 text-[12.5px]">
        <Library size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
        <span>
          {readsAs(folder.layout, sample)}
          {folder.layout === 'videos' && (
            <> <Link to="/settings/core#naming" className={cn('text-primary underline', phone && 'inline-flex min-h-[44px] items-center')}>
              Filename template: Settings &gt; Core
            </Link></>
          )}
        </span>
      </p>
    </div>
  );
}
