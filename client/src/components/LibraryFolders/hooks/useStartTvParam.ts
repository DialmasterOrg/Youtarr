import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// /settings/library?start=tv (Channel Settings > TV Show) opens Start using TV shows.
const START_PARAM = 'start';
const START_TV = 'tv';

/** Calls onStart when the address asks for Start using TV shows, and removes the parameter so it happens once. */
export function useStartTvParam(onStart: () => void): void {
  const location = useLocation();
  const navigate = useNavigate();
  const onStartRef = useRef(onStart);
  onStartRef.current = onStart;

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get(START_PARAM) !== START_TV) return;
    params.delete(START_PARAM);
    const search = params.toString();
    onStartRef.current();
    // An absolute pathname: a relative address inside the page's * route resolves against the full URL.
    navigate({ pathname: location.pathname, search: search ? `?${search}` : '' }, { replace: true, state: location.state });
  }, [location, navigate]);
}
