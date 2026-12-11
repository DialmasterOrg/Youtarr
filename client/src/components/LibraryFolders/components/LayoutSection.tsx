import React, { useId } from 'react';
import { Film, Tv } from '../../../lib/icons';
import type { LibraryFolder, LibraryFolderDetail } from '../../../types/tvShows';
import { layoutName } from '../folderText';
import { LayoutPreviewTree } from './LayoutPreviewTree';
import { SectionHeading } from './SectionHeading';

const TYPE_IS_FIXED = "A folder's type is set when it is created and cannot be changed. "
  + 'To save a channel as a TV show, switch it in Channel Settings > TV Show.';
const MAIN_FOLDER_TYPE = 'The main folder is the downloads folder itself and holds regular videos only. '
  + 'A TV shows folder cannot be added while videos are saved here.';

/** Type: the folder's type, its example tree, and why it stays as it is (UI 5.7.3). */
export function LayoutSection({ folder, detail }: { folder: LibraryFolder; detail: LibraryFolderDetail | null }) {
  const headingId = useId();
  const Icon = folder.layout === 'tv' ? Tv : Film;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-1 px-4 pb-4 pt-3.5">
      <SectionHeading id={headingId}>Type</SectionHeading>
      <p className="flex items-center gap-1.5 text-[13px] font-semibold">
        <Icon size={14} aria-hidden="true" className="shrink-0" />
        {`${layoutName(folder.layout)} folder`}
      </p>
      <LayoutPreviewTree folder={folder} example={detail?.example ?? null} />
      <p className="mt-1.5 text-[12.5px] text-muted-foreground">{folder.name ? TYPE_IS_FIXED : MAIN_FOLDER_TYPE}</p>
    </section>
  );
}
