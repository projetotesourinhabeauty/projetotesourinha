import type { ReactNode } from 'react';

/** No app nativo não muda nada; a moldura de computador só existe na web (desktop-frame.web.tsx). */
export function DesktopFrame({ children }: { appName: string; children: ReactNode }) {
  return <>{children}</>;
}
