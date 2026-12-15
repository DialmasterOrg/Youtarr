import React, { Fragment, useState } from 'react';
import { Copy } from '../../../lib/icons';
import { IconButton } from '../../ui';
import { cn } from '../../../lib/cn';
import { COPY_FAILED_MESSAGE, copyText } from '../../../utils/copyText';
import type { LibraryLayout } from '../../../types/tvShows';
import { ServerPath, SetupServer, setupGuide } from './libraryTypes';

export interface SetupRowsProps {
  server: SetupServer;
  layout: LibraryLayout;
  path: ServerPath;
  /** Called after each copy attempt with whether it worked; without it the rows say so themselves */
  onCopied?: (ok: boolean) => void;
}

/** The settings of a new media server library: a title, a key and value list, and what to leave alone. */
export function SetupRows({ server, layout, path, onCopied }: SetupRowsProps) {
  const guide = setupGuide(server, layout, path);
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = async () => {
    const ok = await copyText(path.text);
    if (onCopied) onCopied(ok);
    else setCopied(ok);
  };
  return (
    <div className="text-[12.5px]">
      <p className="font-semibold">{guide.title}</p>
      <dl className="mt-1.5 grid grid-cols-[minmax(0,150px)_1fr] gap-x-2.5 gap-y-1.5 max-[340px]:grid-cols-1">
        {guide.rows.map((row) => (
          <Fragment key={row.key}>
            <dt className="text-muted-foreground">{row.key}</dt>
            <dd className={cn('flex items-start gap-1 font-medium', row.isPath && 'font-mono text-xs [overflow-wrap:anywhere]')}>
              <span>{row.value}</span>
              {row.isPath && path.copyable && (
                <IconButton size="small" aria-label="Copy path" onClick={() => { void copy(); }} className="max-md:h-11 max-md:w-11">
                  <Copy size={14} />
                </IconButton>
              )}
            </dd>
          </Fragment>
        ))}
      </dl>
      {guide.closing && <p className="mt-1.5 text-muted-foreground">{guide.closing}</p>}
      {path.copyable && !onCopied && (
        <p role="status" className={cn(copied !== null && 'mt-1.5', copied === false ? 'text-destructive' : 'text-muted-foreground')}>
          {copied === null ? '' : copied ? 'Copied' : COPY_FAILED_MESSAGE}
        </p>
      )}
    </div>
  );
}
