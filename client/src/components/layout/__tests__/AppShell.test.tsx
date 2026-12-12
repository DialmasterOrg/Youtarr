import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import axios from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { ThemeEngineProvider } from '../../../contexts/ThemeEngineContext';
import WebSocketContext from '../../../contexts/WebSocketContext';
import { createMockWebSocketContext, deliverSocketMessage } from '../../../test-utils';
import { AppShell } from '../AppShell';
import { NavItem, NavSubItem, isNavSubItemActive } from '../navigation';

const mockNav: { items: NavItem[] } = { items: [] };

jest.mock('../BackgroundDecorations', () => ({
  BackgroundDecorations: () => null,
}));

jest.mock('../NavHeader', () => ({
  NavHeader: ({ toggleDrawer, isCollapsed, layoutPolicy, navItems }: { toggleDrawer: () => void; isCollapsed: boolean; layoutPolicy: { breakpoint: string; navPlacement: string; showHeaderToggleOnMobile: boolean }; navItems: Array<{ label: string }> }) => {
    const showToggle = layoutPolicy.breakpoint === 'mobile'
      ? layoutPolicy.showHeaderToggleOnMobile
      : layoutPolicy.navPlacement === 'sidebar';

    return (
      <>
        <div data-testid="header-nav-items">{navItems.map((item) => item.label).join('|')}</div>
        {showToggle ? (
          <button onClick={toggleDrawer} type="button">
            toggle:{layoutPolicy.navPlacement}:{layoutPolicy.breakpoint}:{String(isCollapsed)}
          </button>
        ) : null}
      </>
    );
  },
}));

jest.mock('../DownloadPauseBanner', () => ({
  __esModule: true,
  default: function MockDownloadPauseBanner() {
    const React = require('react');
    return React.createElement('div', { 'data-testid': 'download-pause-banner' });
  },
}));

jest.mock('../SupportPromptDialog', () => ({
  __esModule: true,
  default: function MockSupportPromptDialog({ token }: { token: string | null }) {
    const React = require('react');
    return React.createElement('div', { 'data-testid': 'support-prompt-dialog', 'data-token': token ?? '' });
  },
}));

jest.mock('../NavSidebar', () => ({
  NavSidebar: ({ collapsed, isTopNav, navItems }: { collapsed: boolean; isTopNav: boolean; navItems: NavItem[] }) => {
    mockNav.items = navItems;
    return (
      <div data-testid="nav-sidebar">
        collapsed:{String(collapsed)}|topnav:{String(isTopNav)}
      </div>
    );
  },
}));

function navItem(key: string): NavItem {
  const found = mockNav.items.find((item) => item.key === key);
  if (!found) throw new Error(`No nav item ${key}`);
  return found;
}

function navSubItem(key: string): NavSubItem {
  const found = mockNav.items.flatMap((item) => item.subItems ?? []).find((subItem) => subItem.key === key);
  if (!found) throw new Error(`No nav sub-item ${key}`);
  return found;
}

function setViewportMatch(isMobile: boolean, isLandscape = false) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches:
        query === '(max-width: 767px)'
          ? isMobile
          : query === '(orientation: landscape)'
            ? isLandscape
            : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

function renderShell(themeMode: 'playful' | 'linear' | 'flat', isMobile = false, isLandscape = false) {
  setViewportMatch(isMobile, isLandscape);
  localStorage.setItem('uiThemeMode', themeMode);

  return render(
    <MemoryRouter initialEntries={['/channels']}>
      <ThemeEngineProvider>
        <AppShell token="test-token" isPlatformManaged={false}>
          <div>Shell content</div>
        </AppShell>
      </ThemeEngineProvider>
    </MemoryRouter>
  );
}

function getLayoutRoot() {
  return screen.getByTestId('layout-contract-root');
}

function getContentFrame() {
  return screen.getByTestId('app-shell-content-frame');
}

describe('AppShell', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('hides the Requests navigation item when configured off', () => {
    setViewportMatch(false);
    localStorage.setItem('uiThemeMode', 'playful');

    render(
      <MemoryRouter initialEntries={['/channels']}>
        <ThemeEngineProvider>
          <AppShell token="test-token" isPlatformManaged={false} showRequestsNavLink={false}>
            <div>Shell content</div>
          </AppShell>
        </ThemeEngineProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId('header-nav-items')).not.toHaveTextContent('Requests');
  });

  it('shows the Requests navigation item when the effective gate is enabled', () => {
    setViewportMatch(false);
    localStorage.setItem('uiThemeMode', 'playful');

    render(
      <MemoryRouter initialEntries={['/requests']}>
        <ThemeEngineProvider>
          <AppShell token="test-token" isPlatformManaged={false} showRequestsNavLink>
            <div>Shell content</div>
          </AppShell>
        </ThemeEngineProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId('header-nav-items')).toHaveTextContent('Requests');
  });

  it('updates nav width when desktop sidebar is collapsed', async () => {
    const user = userEvent.setup();
    renderShell('playful');

    await waitFor(() => {
      expect(document.documentElement.style.getPropertyValue('--nav-width')).toBe('200px');
    });

    await user.click(screen.getByRole('button', { name: /toggle:sidebar:desktop:false/i }));

    await waitFor(() => {
      expect(document.documentElement.style.getPropertyValue('--nav-width')).toBe('65px');
    });

    expect(screen.getByTestId('nav-sidebar')).toHaveTextContent('collapsed:true|topnav:false');
    expect(screen.getByText('Shell content')).toBeInTheDocument();
  }, 10000);

  it('renders the download pause banner inside the content frame', () => {
    renderShell('playful');

    expect(within(getContentFrame()).getByTestId('download-pause-banner')).toBeInTheDocument();
  });

  it('asks nothing about moves and shows no move banner until a move reports progress', () => {
    const getSpy = jest.spyOn(axios, 'get');
    const postSpy = jest.spyOn(axios, 'post');
    const originalFetch = global.fetch;
    const fetchSpy = jest.fn(() => Promise.reject(new Error('no network in tests')));
    global.fetch = fetchSpy as unknown as typeof fetch;
    setViewportMatch(false);
    localStorage.setItem('uiThemeMode', 'playful');

    try {
      render(
        <MemoryRouter initialEntries={['/channels']}>
          <ThemeEngineProvider>
            <WebSocketContext.Provider value={createMockWebSocketContext()}>
              <AppShell token="test-token" isPlatformManaged={false}>
                <div>Shell content</div>
              </AppShell>
            </WebSocketContext.Provider>
          </ThemeEngineProvider>
        </MemoryRouter>
      );

      const urls = [...getSpy.mock.calls, ...postSpy.mock.calls, ...fetchSpy.mock.calls].map((call) => String((call as unknown[])[0]));
      expect(urls.filter((url) => url.includes('/api/tv/reorganize'))).toEqual([]);
      expect(screen.queryByText(/Moving videos/)).not.toBeInTheDocument();
      expect(screen.queryByText(/not moved yet/)).not.toBeInTheDocument();
    } finally {
      global.fetch = originalFetch;
      getSpy.mockRestore();
      postSpy.mockRestore();
    }
  });

  it('mounts the move banner inside the content frame', () => {
    const socket = createMockWebSocketContext();
    setViewportMatch(false);
    localStorage.setItem('uiThemeMode', 'playful');
    render(
      <MemoryRouter initialEntries={['/channels']}>
        <ThemeEngineProvider>
          <WebSocketContext.Provider value={socket}>
            <AppShell token="test-token" isPlatformManaged={false}>
              <div>Shell content</div>
            </AppShell>
          </WebSocketContext.Provider>
        </ThemeEngineProvider>
      </MemoryRouter>
    );

    act(() => deliverSocketMessage(socket, {
      type: 'reorganizeProgress',
      payload: { runId: 5, kind: 'channel', scope: 'UC1', label: 'Rick Astley', status: 'running', total: 10, moved: 3, failed: 0 },
    }));

    expect(within(getContentFrame()).getByText('Moving videos: 3 of 10')).toBeInTheDocument();
  });

  it('mounts the one-time support prompt with the session token', () => {
    renderShell('playful');

    expect(screen.getByTestId('support-prompt-dialog')).toHaveAttribute('data-token', 'test-token');
  });

  it('uses top-nav layout width rules for flat theme', async () => {
    renderShell('flat');

    await waitFor(() => {
      expect(document.documentElement.style.getPropertyValue('--nav-width')).toBe('0px');
    });

    expect(screen.getByTestId('nav-sidebar')).toHaveTextContent('collapsed:false|topnav:true');
    expect(screen.queryByRole('button', { name: /toggle:flat:true/i })).not.toBeInTheDocument();
  });

  it('does not render a mobile header toggle button', async () => {
    renderShell('playful', true);

    await waitFor(() => {
      expect(document.documentElement.style.getPropertyValue('--nav-width')).toBe('0px');
    });

    expect(screen.queryByRole('button', { name: /toggle:sidebar:mobile/i })).not.toBeInTheDocument();
    expect(screen.getByTestId('nav-sidebar')).toHaveTextContent('collapsed:false|topnav:false');
  });

  it('keeps the playful desktop outer frame gutter while using tighter inner frame padding', () => {
    renderShell('playful');

    expect(getLayoutRoot().style.getPropertyValue('--layout-main-padding')).toBe(
      'calc(80px + var(--shell-gap)) var(--shell-gap) var(--shell-gap) calc(var(--nav-width) + var(--shell-gap) * 2)'
    );
    expect(getLayoutRoot().style.getPropertyValue('--layout-content-padding')).toBe('5px 4px');
  });

  it('uses tighter mobile frame padding for playful theme content', () => {
    renderShell('playful', true);

    expect(getLayoutRoot().style.getPropertyValue('--layout-content-padding')).toBe('8px 3px');
    expect(getContentFrame()).toHaveAttribute('data-layout-breakpoint', 'mobile');
  });

  it('uses tighter mobile outer and inner padding for top-nav themes', () => {
    renderShell('flat', true);

    expect(screen.getByRole('main')).toHaveAttribute('data-nav-placement', 'top');
    expect(getLayoutRoot().style.getPropertyValue('--layout-main-padding')).toBe('8px 4px calc(20px + env(safe-area-inset-bottom))');
    expect(getLayoutRoot().style.getPropertyValue('--layout-content-padding')).toBe('8px 4px');
  });

  it('lists the settings sub-items under their Settings page groups, in group order', () => {
    renderShell('playful');

    const groups = (navItem('settings').subItems ?? []).map((subItem) => subItem.group);
    expect(groups.filter((group, index) => group !== groups[index - 1])).toEqual([
      'Downloads & library', 'Media servers', 'Automation & storage', 'Integrations', 'System',
    ]);
    expect(navSubItem('plex').group).toBe('Media servers');
  });

  it('labels the Library folders sub-item Library', () => {
    renderShell('playful');

    expect(navSubItem('library').label).toBe('Library');
    expect(navSubItem('library').to).toBe('/settings/library');
    expect(navSubItem('core').label).toBe('Core');
  });

  it('leaves the settings sub-items off the phone strip, and keeps the other sections on it', () => {
    renderShell('playful');

    expect(navItem('settings').hideSubItemsOnMobile).toBe(true);
    expect(navItem('downloads').hideSubItemsOnMobile).toBeUndefined();
  });

  it('matches the Channels and Videos sub-items exactly', () => {
    renderShell('playful');

    expect(isNavSubItemActive('/subscriptions/find', navSubItem('subscriptions-list'))).toBe(false);
    expect(isNavSubItemActive('/videos/find', navSubItem('videos-downloaded'))).toBe(false);
  });

  it('removes landscape mobile side gutters so the content fills the window', () => {
    renderShell('playful', true, true);

    expect(getLayoutRoot().style.getPropertyValue('--shell-gap')).toBe('0px');
    expect(getLayoutRoot().style.getPropertyValue('--layout-main-padding')).toBe('104px 0 calc(20px + env(safe-area-inset-bottom))');
    expect(getLayoutRoot().style.getPropertyValue('--layout-content-padding')).toBe('0px');
    expect(getLayoutRoot().style.getPropertyValue('--layout-content-frame-radius')).toBe('0px');
  });
});
