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
      setState((prev) => ({
        ...prev,
        config: { ...prev.config, ...partial },
      }));
      showToast('success', 'Configuración actualizada.');
    },
    [showToast]
  );

  const loadPaletasDemo = useCallback(
    (customName?: string) => {
      setState(createPaletasDemoState(customName));
      showToast('info', 'Preset "Negocio de Paletas" cargado con datos de demostración.');
    },
    [showToast]
  );

  const startBlankBusiness = useCallback(
    (nombreNegocio: string) => {
      setState(createBlankBusinessState(nombreNegocio));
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

  const pullFromSheets = useCallback(async () => {
    if (!state.config.appsScriptUrl) {
      showToast('error', 'Configura la URL de Google Apps Script primero.');
      return;
    }
    setSyncing(true);
    const res = await fetchFromGoogleSheets(state.config.appsScriptUrl);
    setSyncing(false);
    if (res.ok && res.data) {
      setState((prev) => ({
        ...prev,
        ...res.data,
        config: {
          ...prev.config,
          ...(res.data?.config || {}),
          appsScriptUrl: prev.config.appsScriptUrl,
          ultimaSincronizacion: new Date().toISOString(),
        },
        syncQueue: [],
      }));
      showToast('success', res.message);
    } else {
      showToast('error', res.message);
    }
  }, [state.config.appsScriptUrl, showToast]);

  const didInitialPullRef = useRef(false);
  useEffect(() => {
    if (
      !didInitialPullRef.current &&
      isOnline &&
      state.config.appsScriptUrl &&
      state.syncQueue.length === 0
    ) {
      didInitialPullRef.current = true;
      void pullFromSheets();
    }
  }, [isOnline, state.config.appsScriptUrl, state.syncQueue.length, pullFromSheets]);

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
