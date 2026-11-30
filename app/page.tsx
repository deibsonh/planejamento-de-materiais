import { redirect } from 'next/navigation';
import { overviewPath } from './workspace-routes';

export default function Page() { redirect(overviewPath); }
