import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Button, Divider, Typography } from '../../ui';
import { Close as CloseIcon } from '../../../lib/icons';
import { FilterConfig } from './types';
import DurationFilter from './filters/DurationFilter';
import DateRangeFilter from './filters/DateRangeFilter';
import DateRangeStringFilter from './filters/DateRangeStringFilter';
import MaxRatingFilter from './filters/MaxRatingFilter';
import ToggleChipFilter from './filters/ToggleChipFilter';
import ChannelFilter from './filters/ChannelFilter';
import { hasActiveFilters, clearAllFilters } from './VideoListFilterChips';
import {
  STATUS_CHIP_DESCRIPTORS,
  isStatusChipId,
  isStatusFilter,
} from './statusFilters';

export interface VideoListFilterPanelProps {
  filters: FilterConfig[];
  variant: 'inline' | 'drawer';
  open: boolean;
  onClose?: () => void;
  customFilters?: React.ReactNode;
  /** A custom filter is narrowing the list, so Clear All is offered for it too */
  customFiltersActive?: boolean;
  /** Clear All's reset of the custom filters, run after the configs' in the same click */
  onClearCustomFilters?: () => void;
}

type CustomFilterClear = Pick<VideoListFilterPanelProps, 'customFiltersActive' | 'onClearCustomFilters'>;

function clearAllActive(filters: FilterConfig[], { customFiltersActive }: CustomFilterClear): boolean {
  return hasActiveFilters(filters) || Boolean(customFiltersActive);
}

function clearAll(filters: FilterConfig[], { onClearCustomFilters }: CustomFilterClear): void {
  clearAllFilters(filters);
  onClearCustomFilters?.();
}

function renderFilter(filter: FilterConfig, compact: boolean): React.ReactNode {
  if (filter.id === 'duration') {
    return (
      <DurationFilter
        minDuration={filter.inputMin}
        maxDuration={filter.inputMax}
        onMinChange={filter.onMinChange}
        onMaxChange={filter.onMaxChange}
        compact={compact}
      />
    );
  }
  if (filter.id === 'dateRange') {
    if (filter.hidden) {
      if (filter.hiddenReason) {
        return (
          <Typography variant="body2" color="text.secondary" style={{ fontStyle: 'italic' }}>
            {filter.hiddenReason}
          </Typography>
        );
      }
      return null;
    }
    return (
      <DateRangeFilter
        dateFrom={filter.dateFrom}
        dateTo={filter.dateTo}
        onFromChange={filter.onFromChange}
        onToChange={filter.onToChange}
        compact={compact}
      />
    );
  }
  if (filter.id === 'dateRangeString') {
    if (filter.hidden) return null;
    return (
      <DateRangeStringFilter
        dateFrom={filter.dateFrom}
        dateTo={filter.dateTo}
        onFromChange={filter.onFromChange}
        onToChange={filter.onToChange}
        compact={compact}
      />
    );
  }
  if (filter.id === 'maxRating') {
    return <MaxRatingFilter value={filter.value} onChange={filter.onChange} compact={compact} />;
  }
  if (isStatusFilter(filter)) {
    const { Icon, noun } = STATUS_CHIP_DESCRIPTORS[filter.id];
    return (
      <ToggleChipFilter
        value={filter.value}
        onChange={filter.onChange}
        icon={<Icon size={16} />}
        inactiveLabel={noun}
        onlyLabel={`Only: ${noun}`}
        excludeLabel={`Hide: ${noun}`}
        offLabel={`Show: ${noun}`}
        restingValue={filter.defaultValue}
      />
    );
  }
  if (filter.id === 'channel') {
    return (
      <ChannelFilter value={filter.value} options={filter.options} onChange={filter.onChange} />
    );
  }
  return null;
}

function filterLabel(filter: FilterConfig): string {
  if (isStatusChipId(filter.id)) return 'Status';
  switch (filter.id) {
    case 'duration':
      return 'Duration';
    case 'dateRange':
    case 'dateRangeString':
      return 'Published Date';
    case 'maxRating':
      return 'Max Rating';
    case 'channel':
      return 'Channel';
  }
  return '';
}

function InlinePanel({ filters, open, customFilters, ...custom }: {
  filters: FilterConfig[]; open: boolean; customFilters?: React.ReactNode;
} & CustomFilterClear) {
  if (!open) return null;
  const nonStatusFilters = filters.filter((f) => !isStatusFilter(f));
  const statusFiltersList = filters.filter(isStatusFilter);
  return (
    <div
      data-testid="video-list-filter-panel-inline"
      // Scoped override: make the floating label notch blend with the panel
      // bg instead of punching through with --card. The matching
      // --input-border / input bg / min-height rules live in index.css,
      // keyed off this data-testid -- keep the two in sync if renaming.
      style={{
        padding: '12px 16px',
        borderBottom: '1px solid var(--border)',
        backgroundColor: 'var(--muted)',
        ['--field-label-background' as string]: 'var(--muted)',
      }}
    >
      <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        {nonStatusFilters.map((filter, index) => (
          <div key={filter.id + '-' + index}>{renderFilter(filter, false)}</div>
        ))}
        {customFilters}
        {clearAllActive(filters, custom) && (
          <Button
            size="small"
            onClick={() => clearAll(filters, custom)}
            style={{ textTransform: 'none', marginLeft: 'auto' }}
            data-testid="video-list-clear-filters"
          >
            Clear All
          </Button>
        )}
        {statusFiltersList.length > 0 && (
          <div
            key="status-group"
            data-testid="video-list-filter-status-group-inline"
            // flexBasis 100% forces this item to a row by itself so toggling
            // a chip's label length can't shuffle the non-status filters on
            // the row above.
            style={{
              flexBasis: '100%',
              display: 'flex',
              flexWrap: 'wrap',
              gap: 8,
              alignItems: 'center',
            }}
          >
            {statusFiltersList.map((sf) => (
              <React.Fragment key={sf.id}>{renderFilter(sf, false)}</React.Fragment>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function DrawerPanel({
  filters,
  open,
  onClose,
  customFilters,
  ...custom
}: {
  filters: FilterConfig[];
  open: boolean;
  onClose?: () => void;
  customFilters?: React.ReactNode;
} & CustomFilterClear) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose?.();
        return;
      }
      if (event.key !== 'Tab' || !panelRef.current) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  if (typeof document === 'undefined') return null;

  // Portal to document.body so an ancestor with transform/filter/contain can't
  // turn the drawer's `position: fixed` into "fixed to the ancestor," which on
  // tall pages (e.g. ChannelVideos inside a Card) drops the drawer at the
  // bottom of the page and scrolls focus there when the close button mounts.
  return createPortal(
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 1299,
          backgroundColor: 'var(--overlay-backdrop-background)',
        }}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="video-list-filter-drawer-title"
        data-testid="video-list-filter-drawer"
        style={{
          position: 'fixed',
          bottom: 'calc(var(--mobile-nav-total-offset, 0px))',
          left: 0,
          right: 0,
          zIndex: 1300,
          backgroundColor: 'var(--card)',
          borderTopLeftRadius: 'var(--radius-ui)',
          borderTopRightRadius: 'var(--radius-ui)',
          maxHeight:
            'calc(100dvh - var(--app-shell-overlay-top-offset, 0px) - var(--mobile-nav-total-offset, 0px) - 24px)',
          overflowY: 'auto',
        }}
      >
        <div style={{ padding: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <Typography id="video-list-filter-drawer-title" variant="h6">
              Filters
            </Typography>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              data-testid="video-list-filter-drawer-close"
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                color: 'var(--foreground)',
                padding: 4,
              }}
            >
              <CloseIcon size={20} />
            </button>
          </div>
          <Divider style={{ marginBottom: 10 }} />

          {(() => {
            const statusFilters = filters.filter(isStatusFilter);
            let statusGroupRendered = false;
            return filters.map((filter, index) => {
              if (isStatusFilter(filter)) {
                if (statusGroupRendered) return null;
                statusGroupRendered = true;
                return (
                  <div key="status-group" style={{ marginBottom: 14 }}>
                    <Typography variant="subtitle2" style={{ marginBottom: 4 }}>
                      Status
                    </Typography>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {statusFilters.map((sf) => (
                        <React.Fragment key={sf.id}>{renderFilter(sf, true)}</React.Fragment>
                      ))}
                    </div>
                  </div>
                );
              }
              return (
                <div key={filter.id + '-' + index} style={{ marginBottom: 14 }}>
                  <Typography variant="subtitle2" style={{ marginBottom: 4 }}>
                    {filterLabel(filter)}
                  </Typography>
                  {renderFilter(filter, true)}
                </div>
              );
            });
          })()}
          {customFilters && <div style={{ marginBottom: 14 }}>{customFilters}</div>}

          <Divider style={{ marginBottom: 10 }} />

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
            <Button
              variant="outlined"
              onClick={() => clearAll(filters, custom)}
              disabled={!clearAllActive(filters, custom)}
              style={{ flex: 1 }}
            >
              Clear All
            </Button>
            <Button variant="contained" onClick={onClose} style={{ flex: 1 }}>
              Close
            </Button>
          </div>
        </div>
      </div>
    </>,
    document.body
  );
}

function VideoListFilterPanel({
  filters, variant, open, onClose, customFilters, customFiltersActive, onClearCustomFilters,
}: VideoListFilterPanelProps) {
  const custom = { customFiltersActive, onClearCustomFilters };
  if (variant === 'drawer') {
    return <DrawerPanel filters={filters} open={open} onClose={onClose} customFilters={customFilters} {...custom} />;
  }
  return <InlinePanel filters={filters} open={open} customFilters={customFilters} {...custom} />;
}

export default VideoListFilterPanel;
