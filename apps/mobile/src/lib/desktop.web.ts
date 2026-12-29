import { useSyncExternalStore } from 'react';

// Mouse ou touchpad como apontador principal: computador. Tablets (mesmo deitados) usam toque.
const query = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(hover: hover) and (pointer: fine)') : null;

function subscribe(onChange: () => void) {
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}

export function useHasMouse(): boolean {
  return useSyncExternalStore(subscribe, () => query?.matches ?? false, () => false);
}
