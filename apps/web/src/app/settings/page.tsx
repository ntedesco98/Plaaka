import type { Metadata } from 'next';
import { Settings } from './Settings';

export const metadata: Metadata = { title: 'Settings' };

export default function SettingsPage() {
  return (
    <div className="narrow">
      <Settings />
    </div>
  );
}
