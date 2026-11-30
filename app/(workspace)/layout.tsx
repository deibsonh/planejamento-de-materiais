import type { ReactNode } from 'react';
import Workspace from '../workspace';

export default function WorkspaceLayout({children}:{children:ReactNode}) {
  return <><Workspace/>{children}</>;
}
