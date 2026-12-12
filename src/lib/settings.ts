import { useEffect, useState } from 'react';
import type { Mode } from '../hooks/usePlayback';

export interface Settings {
  mode: Mode;
  lockScreenControls: boolean;
}

const KEY = 'onda.settings';
const defaults: Settings = { mode: 'browser', lockScreenControls: true };

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(() => {
    try {
      return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
    } catch {
      return defaults;
    }
  });
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(settings)), [settings]);
  const update = (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch }));
  return [settings, update] as const;
}
