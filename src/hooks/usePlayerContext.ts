import { createContext, useContext } from 'react';
import type { Player } from './usePlayer';

export const PlayerContext = createContext<Player | null>(null);
export const usePlayerCtx = () => useContext(PlayerContext)!;
