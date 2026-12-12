import React from 'react';
import { renderHook } from '@testing-library/react';
import { MemoryRouter, NavigationType, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { useStartTvParam } from '../useStartTvParam';

function renderAt(entry: string | { pathname: string; search: string; state: unknown }) {
  const onStart = jest.fn();
  const seen: Array<{ path: string; state: unknown; type: string }> = [];
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/settings/library/*" element={<>{children}</>} />
      </Routes>
    </MemoryRouter>
  );
  renderHook(() => {
    useStartTvParam(onStart);
    const location = useLocation();
    const type = useNavigationType();
    seen.push({ path: `${location.pathname}${location.search}`, state: location.state, type });
  }, { wrapper });
  return { onStart, last: () => seen[seen.length - 1] };
}

describe('useStartTvParam', () => {
  test('start=tv calls onStart once and removes the parameter with the path kept', () => {
    const { onStart, last } = renderAt('/settings/library/Kids?start=tv');
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(last().path).toBe('/settings/library/Kids');
  });

  test('removes it by replacing the entry, so Back does not return to the parameter', () => {
    const { last } = renderAt('/settings/library?start=tv');
    expect(last().type).toBe(NavigationType.Replace);
  });

  test('other parameters and the route state stay', () => {
    const { onStart, last } = renderAt({ pathname: '/settings/library', search: '?a=1&start=tv', state: { fromList: true } });
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(last()).toEqual({ path: '/settings/library?a=1', state: { fromList: true }, type: NavigationType.Replace });
  });

  test.each(['/settings/library', '/settings/library?start=other'])('%s calls nothing and keeps the address', (path) => {
    const { onStart, last } = renderAt(path);
    expect(onStart).not.toHaveBeenCalled();
    expect(last().path).toBe(path);
    expect(last().type).toBe(NavigationType.Pop);
  });
});
