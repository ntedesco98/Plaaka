import type { MeResponse } from '@plaaka/validation';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTheme } from '@/theme/ThemeProvider';
import { api, secureTokenStore, setSessionExpiredHandler } from './api';
import { forgetAttestationKey } from './attestation';
import { forgetChatKey } from './chat';

interface SessionValue {
  me: MeResponse | null;
  loading: boolean;
  setMe: (m: MeResponse | null) => void;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMeState] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const { setPreference } = useTheme();

  const setMe = useCallback(
    (m: MeResponse | null) => {
      setMeState(m);
      // The theme is saved per user (build prompt §13).
      if (m) setPreference(m.theme);
    },
    [setPreference],
  );

  useEffect(() => {
    setSessionExpiredHandler(() => setMeState(null));
    (async () => {
      if (await secureTokenStore.get()) {
        try {
          setMe(await api.me());
        } catch {
          setMeState(null);
        }
      }
      setLoading(false);
    })();
  }, [setMe]);

  const signOut = useCallback(async () => {
    await api.logout().catch(() => undefined);
    // Chat keys belong to this account on this device; another account must not inherit them.
    await forgetChatKey().catch(() => undefined);
    await forgetAttestationKey().catch(() => undefined);
    setMeState(null);
  }, []);

  const value = useMemo(() => ({ me, loading, setMe, signOut }), [me, loading, setMe, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
