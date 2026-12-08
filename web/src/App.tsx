import { useEffect } from 'react';
import { FunnelBoard } from './components/FunnelBoard';

export function App() {
  useEffect(() => {
    if (window.location.pathname !== '/sales/funnel') {
      window.history.replaceState(null, '', '/sales/funnel');
    }
  }, []);

  return <FunnelBoard />;
}
