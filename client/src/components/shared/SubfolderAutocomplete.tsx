import React, { useMemo, useState, useId, useEffect, useRef } from 'react';
import {
  InputLabel,
  Select,
  MenuItem,
  Typography,
  Divider,
} from '../ui';
import { Settings as SettingsIcon, FolderX as FolderOffIcon, Plus as AddIcon } from '../../lib/icons';
import {
  GLOBAL_DEFAULT_SENTINEL,
  ROOT_SENTINEL,
  isUsingDefaultSubfolder,
  isExplicitlyNoSubfolder,
  isExplicitlyRoot,
} from '../../utils/channelHelpers';
import { AddSubfolderDialog } from './AddSubfolderDialog';
import { addSubfolderPrefix, stripSubfolderPrefix } from '../../utils/subfolderDisplay';
import { describeRequestError, serverErrorMessage } from '../../utils/requestError';

/**
 * Represents an option in the subfolder autocomplete
 */
interface SubfolderOption {
  label: string;
  value: string | null;
  isSpecial: boolean;
  isAddNew: boolean;
  group: 'special' | 'subfolders' | 'actions';
  /** When set, the option stays listed but cannot be chosen; this is the reason shown under it */
  disabledReason?: string;
  /** A second line under an enabled option */
  caption?: string;
}

type SubfolderMode = 'global' | 'channel' | 'download';

interface SubfolderAutocompleteProps {
  /** Current value (clean, without __ prefix). null = root (backwards compat), ##USE_GLOBAL_DEFAULT## = use default */
  value: string | null | undefined;
  /** Callback when value changes. meta.isNewlyCreated is true when the value came from the Add Subfolder dialog */
  onChange: (value: string | null, meta?: { isNewlyCreated?: boolean }) => void;
  /** List of existing subfolders (with __ prefix from API) */
  subfolders: string[];
  /** Subfolders (with __ prefix) that are TV show folders: listed, but not selectable */
  tvSubfolders?: string[];
  /** Channel settings: a TV show folder can be chosen (the channel is saved as a TV show) */
  tvFoldersSelectable?: boolean;
  /** Global default subfolder for display purposes (without __ prefix) */
  defaultSubfolderDisplay?: string | null;
  /** Mode determines available options */
  mode: SubfolderMode;
  /** Whether the input is disabled */
  disabled?: boolean;
  /** Whether data is loading */
  loading?: boolean;
  /** Helper text to display below the input */
  helperText?: string;
  /** Label for the input */
  label?: string;
  /** Optional callback to persist a newly added subfolder (e.g. via API) */
  createSubfolder?: (name: string) => Promise<void>;
  /** Whether to render the inline "Add Subfolder" action (default true). Set false when the parent provides its own add flow */
  showAddAction?: boolean;
  /** 'download' mode only: what the "no override" choice is called where "channel settings" would not fit */
  noOverrideLabel?: string;
}

const ADD_NEW_SENTINEL = '__ADD_NEW__';
const CREATE_FAILED_MESSAGE = 'Failed to create subfolder';
const NO_TV_SUBFOLDERS: string[] = [];
const TV_FOLDER_REASON = 'TV shows folders are set per channel, in Channel Settings.';
const TV_FOLDER_CAPTION = 'TV shows folder. This channel is saved as a TV show.';
const MAIN_FOLDER_REASON = 'The main folder is not available while TV shows folders exist.';

/**
 * Reusable subfolder autocomplete component
 * Supports three modes:
 * - 'global': For CoreSettingsSection - shows "No Subfolder (root)" + existing subfolders + Add
 * - 'channel': For channel settings - adds "Default Subfolder" and "No Subfolder" special options + Add
 * - 'download': For manual downloads - adds "No override" option plus channel options + Add
 */
export function SubfolderAutocomplete({
  value,
  onChange,
  subfolders,
  tvSubfolders = NO_TV_SUBFOLDERS,
  tvFoldersSelectable = false,
  defaultSubfolderDisplay,
  mode,
  disabled = false,
  loading = false,
  helperText,
  label = 'Subfolder',
  createSubfolder,
  showAddAction = true,
  noOverrideLabel = 'No override (use channel settings)',
}: SubfolderAutocompleteProps) {
  // State for the Add Subfolder dialog
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  // Pending flag: true → open the dialog on the next effect flush (avoids Radix layer conflicts)
  const [pendingAddDialog, setPendingAddDialog] = useState(false);
  // Track locally added subfolders (not yet on filesystem)
  const [localSubfolders, setLocalSubfolders] = useState<string[]>([]);
  // Controlled open state for the underlying Select
  const [isOpen, setIsOpen] = useState(false);
  // The server's reason when the last added subfolder could not be created
  const [createError, setCreateError] = useState<string | null>(null);
  // A failed create settles later: it must act on what the parent holds then, not on the render that started it
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };

  // Open AddSubfolderDialog after the Select has closed and React has flushed
  useEffect(() => {
    if (pendingAddDialog) {
      setAddDialogOpen(true);
      setPendingAddDialog(false);
    }
  }, [pendingAddDialog]);
  // Stable id for label ↔ input association
  const inputId = useId();

  // Combine API subfolders with locally added ones
  const allSubfolders = useMemo(() => {
    const combined = new Set([...subfolders, ...localSubfolders]);
    return Array.from(combined).sort();
  }, [subfolders, localSubfolders]);

  // Build options based on mode
  const options = useMemo((): SubfolderOption[] => {
    const opts: SubfolderOption[] = [];
    // The main folder cannot be chosen once any TV show folder exists
    const mainFolderReason = tvSubfolders.length > 0 ? MAIN_FOLDER_REASON : undefined;

    // Add special options based on mode
    if (mode === 'global') {
      // "No Subfolder" option - maps to null (root directory)
      opts.push({
        label: 'No Subfolder (root)',
        value: null,
        isSpecial: true,
        isAddNew: false,
        group: 'special',
        disabledReason: mainFolderReason,
      });
    } else if (mode === 'channel') {
      // "No Subfolder" option - maps to null (backwards compatible root)
      opts.push({
        label: 'No Subfolder (root)',
        value: null,
        isSpecial: true,
        isAddNew: false,
        group: 'special',
        disabledReason: mainFolderReason,
      });

      // "Default Subfolder" option - maps to ##USE_GLOBAL_DEFAULT##
      const defaultLabel = defaultSubfolderDisplay
        ? `Default Subfolder (__${defaultSubfolderDisplay})`
        : 'Default Subfolder (root)';
      opts.push({
        label: defaultLabel,
        value: GLOBAL_DEFAULT_SENTINEL,
        isSpecial: true,
        isAddNew: false,
        group: 'special',
      });
    } else if (mode === 'download') {
      // "No override" option - maps to null (no override)
      opts.push({
        label: noOverrideLabel,
        value: null,
        isSpecial: true,
        isAddNew: false,
        group: 'special',
      });

      // "Root directory" option - explicitly download to root (no subfolder)
      opts.push({
        label: 'Root directory (no subfolder)',
        value: ROOT_SENTINEL,
        isSpecial: true,
        isAddNew: false,
        group: 'special',
        disabledReason: mainFolderReason,
      });

      // "Use Global Default" option - uses global default subfolder
      opts.push({
        label: 'Use Global Default Subfolder',
        value: GLOBAL_DEFAULT_SENTINEL,
        isSpecial: true,
        isAddNew: false,
        group: 'special',
      });
    }

    // Add existing subfolders (strip __ prefix from display, store clean value)
    allSubfolders.forEach((folder) => {
      const cleanValue = stripSubfolderPrefix(folder);
      const displayLabel = addSubfolderPrefix(folder);
      const isTvFolder = tvSubfolders.includes(folder);
      opts.push({
        label: displayLabel,
        value: cleanValue,
        isSpecial: false,
        isAddNew: false,
        group: 'subfolders',
        disabledReason: isTvFolder && !tvFoldersSelectable ? TV_FOLDER_REASON : undefined,
        caption: isTvFolder && tvFoldersSelectable ? TV_FOLDER_CAPTION : undefined,
      });
    });

    // Note: "Add Subfolder" is rendered as a button BELOW the Select, not as a dropdown option.
    // This makes it reliably clickable in tests without depending on Radix Select portal events.

    return opts;
  }, [mode, allSubfolders, tvSubfolders, tvFoldersSelectable, defaultSubfolderDisplay, noOverrideLabel]);

  // Find the current option based on value
  const currentOption = useMemo((): SubfolderOption | null => {
    if (mode === 'global') {
      // For global mode, null/empty means root
      if (!value) {
        return options.find((o) => o.value === null && o.isSpecial) || null;
      }
      // Find existing subfolder option
      const existingOption = options.find((o) => o.value === value && !o.isAddNew);
      if (existingOption) return existingOption;
      // Custom value (shouldn't happen without freeSolo, but handle gracefully)
      return {
        label: `__${value}`,
        value: value as string,
        isSpecial: false,
        isAddNew: false,
        group: 'subfolders',
      };
    }

    if (mode === 'channel') {
      if (isExplicitlyNoSubfolder(value)) {
        // null/empty = root (backwards compatible)
        return options.find((o) => o.value === null && o.isSpecial) || null;
      }
      if (isUsingDefaultSubfolder(value)) {
        // ##USE_GLOBAL_DEFAULT## = use global default
        return options.find((o) => o.value === GLOBAL_DEFAULT_SENTINEL) || null;
      }
      // Specific subfolder
      const existingOption = options.find((o) => o.value === value && !o.isAddNew);
      if (existingOption) return existingOption;
      // Custom value
      return {
        label: `__${value}`,
        value: value as string,
        isSpecial: false,
        isAddNew: false,
        group: 'subfolders',
      };
    }

    if (mode === 'download') {
      if (value === null || value === undefined) {
        return options.find((o) => o.value === null && o.isSpecial) || null;
      }
      if (isExplicitlyRoot(value)) {
        return options.find((o) => o.value === ROOT_SENTINEL) || null;
      }
      if (isUsingDefaultSubfolder(value)) {
        return options.find((o) => o.value === GLOBAL_DEFAULT_SENTINEL) || null;
      }
      // Specific subfolder
      const existingOption = options.find((o) => o.value === value && !o.isAddNew);
      if (existingOption) return existingOption;
      // Custom value
      return {
        label: `__${value}`,
        value: value as string,
        isSpecial: false,
        isAddNew: false,
        group: 'subfolders',
      };
    }

    return null;
  }, [value, options, mode]);

  // Handle option selection from Select
  const handleSelectChange = (event: { target: { value: string } }) => {
    const val = event.target.value;
    if (val === ADD_NEW_SENTINEL) {
      setAddDialogOpen(true);
      return;
    }
    if (val === '__NULL_SELECT__') {
      onChange(null);
      return;
    }
    onChange(val);
  };

  // Handle new subfolder addition from dialog
  const handleAddSubfolder = (newName: string) => {
    const previousValue = value ?? null;
    setCreateError(null);
    // Optimistically show it immediately.
    setLocalSubfolders((prev) => [...prev, addSubfolderPrefix(newName)]);
    onChange(newName, { isNewlyCreated: true });
    setAddDialogOpen(false);
    // Persist so it survives navigation and is reusable everywhere.
    if (createSubfolder) {
      createSubfolder(newName).catch((err: unknown) => {
        console.error('Failed to persist subfolder:', describeRequestError(err));
        setLocalSubfolders((prev) => prev.filter((folder) => folder !== addSubfolderPrefix(newName)));
        // Only undo the selection the add made; a folder picked meanwhile stays.
        const current = latest.current.value;
        if (current != null && stripSubfolderPrefix(current) === stripSubfolderPrefix(newName)) {
          latest.current.onChange(previousValue);
        }
        // The create hook rejects with an Error that already carries the server's text.
        setCreateError(err instanceof Error && err.message ? err.message : serverErrorMessage(err, CREATE_FAILED_MESSAGE));
      });
    }
  };

  // Convert the current option value to a string for Select
  const selectValue = currentOption
    ? (currentOption.value === null ? '__NULL_SELECT__' : currentOption.value)
    : '__NULL_SELECT__';

  const renderOptionLabel = (option: SubfolderOption) => (
    <span style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
      {option.isAddNew && <AddIcon size={14} style={{ color: 'var(--primary)' }} />}
      {option.isSpecial && (option.value === null || option.value === ROOT_SENTINEL) && (
        <FolderOffIcon size={14} style={{ color: 'var(--muted-foreground)' }} />
      )}
      {option.isSpecial && option.value === GLOBAL_DEFAULT_SENTINEL && (
        <SettingsIcon size={14} style={{ color: 'var(--muted-foreground)' }} />
      )}
      <Typography
        component="span"
        variant="body2"
        style={{
          fontStyle: option.isSpecial ? 'italic' : 'normal',
          color: option.isAddNew
            ? 'var(--primary)'
            : option.isSpecial
            ? 'var(--muted-foreground)'
            : undefined,
          fontWeight: option.isAddNew ? 500 : undefined,
        }}
      >
        {option.label}
      </Typography>
    </span>
  );

  const hasSubfolders = options.some((o) => o.group === 'subfolders');
  const hasActions = options.some((o) => o.group === 'actions');

  return (
    <>
      {/* The div groups the accessible label + hidden input + visual Select.
          The label element associates with the input via htmlFor/id.
          The hidden input provides role="combobox", accessible name, and value
          for test queries (getByLabelText, getByRole, toHaveValue). */}
      <div style={{ position: 'relative', width: '100%' }}>
        {/* Accessible label – found by getByLabelText */}
        <InputLabel htmlFor={inputId} className="mb-1 block">
          {label}
        </InputLabel>

        {/* Visually-hidden accessible input: role="combobox", holds the display
            value when the dropdown is closed (cleared when open so that the option
            text in the portal is the single match for getByText queries). */}
        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          readOnly
          disabled={disabled || loading}
          value={isOpen ? '' : (currentOption?.label ?? '')}
          onClick={() => { if (!disabled && !loading) setIsOpen(true); }}
          onChange={() => {/* controlled via onClick/state */}}
          // sr-only: accessible in JSDOM but out of visual flow
          style={{
            position: 'absolute',
            width: '1px',
            height: '1px',
            padding: 0,
            margin: '-1px',
            overflow: 'hidden',
            clip: 'rect(0, 0, 0, 0)',
            whiteSpace: 'nowrap',
            border: 0,
          }}
        />

        {/* Visual Select – handles all user interaction */}
        <Select
          value={selectValue}
          onChange={handleSelectChange}
          disabled={disabled || loading}
          label={label}
          fullWidth
          // Radix would copy the selected item's content, reason caption included, into the trigger
          renderValue={() => (currentOption ? renderOptionLabel(currentOption) : null)}
          open={isOpen}
          onOpen={() => setIsOpen(true)}
          onClose={() => setIsOpen(false)}
          style={{ width: '100%' }}
        >
        {options.map((option, idx) => {
          const optValue = option.value === null ? '__NULL_SELECT__' : option.value ?? '';

          const menuItemContent = renderOptionLabel(option);
          const secondLine = option.disabledReason ?? option.caption;
          const menuItemBody = secondLine ? (
            <span style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
              {menuItemContent}
              <Typography variant="caption" color="text.secondary" style={{ display: 'block', whiteSpace: 'normal' }}>
                {secondLine}
              </Typography>
            </span>
          ) : menuItemContent;

          // Insert dividers between groups
          const prevOption = options[idx - 1];
          const showDivider = prevOption && prevOption.group !== option.group
            && ((option.group === 'subfolders' && hasSubfolders)
              || (option.group === 'actions' && (hasSubfolders || hasActions)));

          return (
            <React.Fragment key={`${optValue}-${idx}`}>
              {showDivider && <Divider style={{ margin: '4px 0' }} />}
              <MenuItem value={optValue} disabled={Boolean(option.disabledReason)}>
                {menuItemBody}
              </MenuItem>
            </React.Fragment>
          );
        })}
      </Select>
      {helperText && (
        <Typography variant="caption" color="text.secondary" style={{ marginTop: 4, display: 'block' }}>
          {helperText}
        </Typography>
      )}
      {createError && (
        <Typography role="alert" variant="caption" color="error" style={{ marginTop: 4, display: 'block' }}>
          {createError}
        </Typography>
      )}
      {/* "Add Subfolder" lives outside the Radix portal so it sits inside the
          Dialog's DOM subtree and keeps pointer-events: auto even when a parent
          Radix Dialog has set body pointer-events to none. */}
      {showAddAction && (
        <button
          type="button"
          aria-label="Open add subfolder dialog"
          onClick={() => { setIsOpen(false); setPendingAddDialog(true); }}
          style={{
            marginTop: 4,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            color: 'var(--primary)',
            fontSize: '0.8rem',
            fontWeight: 500,
            padding: '2px 0',
            pointerEvents: 'auto',
          }}
        >
          <AddIcon size={14} style={{ color: 'var(--primary)' }} />
          Add Subfolder
        </button>
      )}
      </div>
      {showAddAction && (
        <AddSubfolderDialog
          open={addDialogOpen}
          onClose={() => setAddDialogOpen(false)}
          onAdd={handleAddSubfolder}
          existingSubfolders={allSubfolders}
        />
      )}
    </>
  );
}

export default SubfolderAutocomplete;