import React, { useState } from 'react';
import { Copy } from '../../../lib/icons';
import { IconButton } from '../../ui';
import { cn } from '../../../lib/cn';
import { COPY_FAILED_MESSAGE, copyText } from '../../../utils/copyText';
import { ServerPath, folderServerPath, joinServerPath } from '../LibraryCheck/libraryTypes';
import { genericEditLine } from './reorganizeText';

/** A path inside a step's sentence, with its copy button when it is a real path. */
export function StepPath({ text, copyable }: { text: string; copyable: boolean }) {
  return (
    <>
      <span className="font-mono text-xs [overflow-wrap:anywhere]">{text}</span>
      {copyable && <CopyPathButton text={text} />}
    </>
  );
}

/** A step's text around folder paths: one path inside the sentence, several listed after it. */
export function FolderPathsStep({ lead, tail, paths }: { lead: string; tail: string; paths: ServerPath[] }) {
  if (paths.length === 1) return <>{lead}<StepPath text={paths[0].text} copyable={paths[0].copyable} />{tail}</>;
  return (
    <>
      {lead}
      <ul aria-label="Folders to add" className="m-0 mt-1 list-none space-y-0.5 p-0">
        {paths.map((path) => <li key={path.text}><StepPath text={path.text} copyable={path.copyable} /></li>)}
      </ul>
      {tail}
    </>
  );
}

/**
 * The library edit when Youtarr cannot see a media server, on Youtarr's own paths (the caller
 * adds OWN_PATH_CAVEAT under its own paths). The review and the result show the same one.
 */
export function OwnPathsEditStep({ ownBase, folders }: { ownBase: string; folders: string[] }) {
  const paths = folders.map((name) => (
    ownBase ? { text: joinServerPath(ownBase, name), copyable: true } : folderServerPath(name, null, 'your media server')
  ));
  const { lead, tail } = genericEditLine(ownBase, paths.length);
  return <div className="text-sm leading-relaxed"><FolderPathsStep lead={lead} tail={tail} paths={paths} /></div>;
}

/** A copy button for a path in a step, which says whether the copy worked. */
function CopyPathButton({ text }: { text: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = async () => setCopied(await copyText(text));
  return (
    <span className="inline-flex items-center gap-1 align-middle">
      <IconButton size="small" aria-label="Copy path" onClick={() => { void copy(); }} className="max-md:h-11 max-md:w-11">
        <Copy size={14} />
      </IconButton>
      <span role="status" className={cn('text-xs', copied === false ? 'text-destructive' : 'text-muted-foreground')}>
        {copied === null ? '' : copied ? 'Copied' : COPY_FAILED_MESSAGE}
      </span>
    </span>
  );
}

export default CopyPathButton;
