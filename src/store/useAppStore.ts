import { useCallback, useEffect, useRef, useState } from 'react';
import { createBlankBusinessState, createPaletasDemoState } from '../data/demoPreset';
import { fetchFromGoogleSheets, syncWithGoogleSheets } from '../services/sheetsSync';
import type { AppState, BusinessConfig } from '../types/domain';
import type { ActionResult } from './engine';

const STORAGE_KEY = 'rhema_stock_state_v1';

function loadInitialState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AppState;
      if (parsed && parsed.config && Array.isArray(parsed.categories)) {
        return parsed;
      }
    }
  } catch {
    // ignore corrupted storage and fall back to demo
  }
  return createPaletasDemoState();
}

export function useAppStore() {
  const [state, setState] = useState<AppState>(() => loadInitialState());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(
    null
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota errors
    }
  }, [state]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const showToast = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const applyAction = useCallback(
    (fn: (prev: AppState) => ActionResult, successMessage?: string): boolean => {
      let succeeded = false;
      setState((prev) => {
        const res = fn(prev);
        if (!res.ok) {
          showToast('error', res.error || 'No se pudo completar la operación.');
          return prev;
        }
        succeeded = true;
        if (successMessage) showToast('success', successMessage);
        return res.state;
      });
      return succeeded;
    },
    [showToast]
  );

  const updateConfig = useCallback(
    (partial: Partial<BusinessConfig>) => {
      setState((prev) => {
        const nextConfig = { ...prev.config, ...partial };
        const shouldQueue = Boolean(nextConfig.appsScriptUrl);
        return {
          ...prev,
          config: nextConfig,
          syncQueue: shouldQueue
            ? [
                ...prev.syncQueue,
                {
                  id: `SYNC-${Date.now()}`,
                  timestamp: new Date().toISOString(),
                  action: 'UPSERT_ALL',
                  entity: 'config',
                  payload: nextConfig,
                  retries: 0,
                },
              ]
            : prev.syncQueue,
        };
      });
      showToast('success', 'Configuración actualizada.');
    },
    [showToast]
  );

  const loadPaletasDemo = useCallback(
    (customName?: string) => {
      setState((prev) => {
        const next = createPaletasDemoState(customName);
        const url = prev.config.appsScriptUrl;
        return {
          ...next,
          config: { ...next.config, appsScriptUrl: url },
          syncQueue: url
            ? [
                {
                  id: `SYNC-${Date.now()}`,
                  timestamp: new Date().toISOString(),
                  action: 'UPSERT_ALL',
                  entity: 'reset_demo',
                  payload: {},
                  retries: 0,
                },
              ]
            : [],
        };
      });
      showToast('info', 'Preset "Negocio de Paletas" cargado con datos de demostración.');
    },
    [showToast]
  );

  const startBlankBusiness = useCallback(
    (nombreNegocio: string) => {
      setState((prev) => {
        const next = createBlankBusinessState(nombreNegocio);
        const url = prev.config.appsScriptUrl;
        return {
          ...next,
          config: { ...next.config, appsScriptUrl: url },
          syncQueue: url
            ? [
                {
                  id: `SYNC-${Date.now()}`,
                  timestamp: new Date().toISOString(),
                  action: 'UPSERT_ALL',
                  entity: 'reset_blank',
                  payload: {},
                  retries: 0,
                },
              ]
            : [],
        };
      });
      showToast('info', `Espacio limpio creado para "${nombreNegocio}".`);
    },
    [showToast]
  );

  const syncNow = useCallback(async () => {
    if (!state.config.appsScriptUrl) {
      showToast('info', 'Configura la URL de Google Apps Script en Configuración para sincronizar.');
      return;
    }
    setSyncing(true);
    const result = await syncWithGoogleSheets(state.config.appsScriptUrl, state);
    setSyncing(false);
    if (result.ok) {
      setState((prev) => ({
        ...prev,
        config: { ...prev.config, ultimaSincronizacion: result.timestamp },
        syncQueue: [],
      }));
      showToast('success', result.message);
    } else {
      showToast('error', result.message);
    }
  }, [state, showToast]);

  const pullingRef = useRef(false);
  const pullFromSheets = useCallback(
    async (silent = false) => {
      if (!state.config.appsScriptUrl) {
        if (!silent) showToast('error', 'Configura la URL de Google Apps Script primero.');
        return;
      }
      if (pullingRef.current) return;
      pullingRef.current = true;
      if (!silent) setSyncing(true);
      const res = await fetchFromGoogleSheets(state.config.appsScriptUrl);
      if (!silent) setSyncing(false);
      pullingRef.current = false;

      if (res.ok && res.data) {
        setState((prev) => {
          // Do not overwrite if local changes were queued while fetching
          if (prev.syncQueue.length > 0) return prev;
          return {
            ...prev,
            ...res.data,
            config: {
              ...prev.config,
              ...(res.data?.config || {}),
              appsScriptUrl: prev.config.appsScriptUrl,
              ultimaSincronizacion: new Date().toISOString(),
            },
            syncQueue: [],
          };
        });
        if (!silent) showToast('success', res.message);
      } else if (!silent) {
        showToast('error', res.message);
      }
    },
    [state.config.appsScriptUrl, showToast]
  );

  const didInitialPullRef = useRef(false);
  useEffect(() => {
    if (
      !didInitialPullRef.current &&
      isOnline &&
      state.config.appsScriptUrl &&
      state.syncQueue.length === 0
    ) {
      didInitialPullRef.current = true;
      void pullFromSheets(false);
    }
  }, [isOnline, state.config.appsScriptUrl, state.syncQueue.length, pullFromSheets]);

  // Background silent pull every 2s (sequential, only when tab is visible and no local queue)
  useEffect(() => {
    if (!isOnline || !state.config.appsScriptUrl) return;
    let cancelled = false;
    let timerId: number | undefined;

    const scheduleNext = () => {
      if (cancelled) return;
      timerId = window.setTimeout(async () => {
        if (
          !cancelled &&
          document.visibilityState === 'visible' &&
          !syncing &&
          state.syncQueue.length === 0
        ) {
          await pullFromSheets(true);
        }
        scheduleNext();
      }, 2000);
    };

    scheduleNext();

    const handleVisibilityOrFocus = () => {
      if (
        document.visibilityState === 'visible' &&
        !syncing &&
        state.syncQueue.length === 0
      ) {
        void pullFromSheets(true);
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [isOnline, state.config.appsScriptUrl, state.syncQueue.length, syncing, pullFromSheets]);

  // Auto-flush pending queue when coming back online
  useEffect(() => {
    if (isOnline && state.syncQueue.length > 0 && state.config.appsScriptUrl && !syncing) {
      void syncNow();
    }
  }, [isOnline, state.syncQueue.length, state.config.appsScriptUrl, syncing, syncNow]);

  const importFullState = useCallback(
    (newState: AppState) => {
      setState(newState);
      showToast('success', 'Datos importados correctamente.');
    },
    [showToast]
  );

  return {
    state,
    isOnline,
    syncing,
    toast,
    setToast,
    showToast,
    applyAction,
    updateConfig,
    loadPaletasDemo,
    startBlankBusiness,
    syncNow,
    pullFromSheets,
    importFullState,
  };
}
