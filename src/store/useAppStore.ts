import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { createBlankBusinessState, createPaletasDemoState } from '../data/demoPreset';
import { auth, signInWithGooglePopup, signOutFirebase } from '../firebase';
import {
  FIRESTORE_COLLECTIONS,
  type FirestoreCollectionKey,
  migrateLegacyWorkspaceIfNeeded,
  pushStateToFirestore,
  subscribeToFirestoreWorkspace,
} from '../services/firestoreSync';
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
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(
    null
  );
  const dirtyCollectionsRef = useRef<Set<FirestoreCollectionKey>>(new Set());

  const markDirtyCollections = useCallback((prev: AppState, next: AppState) => {
    for (const key of FIRESTORE_COLLECTIONS) {
      if (prev[key] !== next[key]) {
        dirtyCollectionsRef.current.add(key);
      }
    }
  }, []);

  // Normalize 127.0.0.1 to localhost for Firebase Auth popup compatibility
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hostname === '127.0.0.1') {
      const url = new URL(window.location.href);
      url.hostname = 'localhost';
      window.location.replace(url.toString());
    }
  }, []);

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

  // Track Firebase Auth state
  const firebaseUserRef = useRef<User | null>(null);
  firebaseUserRef.current = firebaseUser;

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      firebaseUserRef.current = user;
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Subscribe to real-time Firestore workspace when signed in
  const seededFirestoreRef = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    if (!firebaseUser) {
      seededFirestoreRef.current = false;
      return;
    }

    const userEmail = firebaseUser.email || '';
    const unsub = subscribeToFirestoreWorkspace(
      userEmail,
      (remotePartial, hasRemoteData, resolvedRole) => {
        if (!hasRemoteData) {
          if (!seededFirestoreRef.current) {
            seededFirestoreRef.current = true;
            void (async () => {
              const legacy = await migrateLegacyWorkspaceIfNeeded(firebaseUser.uid);
              const seedState = legacy ? { ...stateRef.current, ...legacy } : stateRef.current;
              await pushStateToFirestore(firebaseUser.uid, seedState);
            })().catch((err) => {
              showToast(
                'error',
                err instanceof Error ? err.message : 'Error inicializando Firestore.'
              );
            });
          }
          return;
        }

        setState((prev) => {
          if (prev.syncQueue.length > 0) {
            const dirty = dirtyCollectionsRef.current;
            const merged: AppState = { ...prev };
            let changed = false;
            for (const key of FIRESTORE_COLLECTIONS) {
              if (!dirty.has(key) && remotePartial[key] !== undefined) {
                (merged as unknown as Record<string, unknown>)[key] = remotePartial[key];
                changed = true;
              }
            }
            if (!changed) return prev;
            if (!dirty.has('config') && remotePartial.config) {
              merged.config = {
                ...prev.config,
                ...remotePartial.config,
                usuarioActual: firebaseUser.displayName || userEmail || prev.config.usuarioActual,
                rolActual: resolvedRole || prev.config.rolActual,
                appsScriptUrl: prev.config.appsScriptUrl,
                ultimaSincronizacion: new Date().toISOString(),
              };
            }
            return merged;
          }
          return {
            ...prev,
            ...remotePartial,
            config: {
              ...prev.config,
              ...(remotePartial.config || {}),
              usuarioActual: firebaseUser.displayName || userEmail || prev.config.usuarioActual,
              rolActual: resolvedRole || prev.config.rolActual,
              appsScriptUrl: prev.config.appsScriptUrl,
              ultimaSincronizacion: new Date().toISOString(),
            },
            syncQueue: [],
          };
        });
      },
      (deniedMsg) => {
        showToast('error', deniedMsg);
      }
    );

    return () => unsub();
  }, [firebaseUser, showToast]);

  const loginWithGoogle = useCallback(async () => {
    try {
      await signInWithGooglePopup();
      showToast('success', 'Conectado a Firestore en tiempo real.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.';
      showToast('error', msg);
    }
  }, [showToast]);

  const logoutGoogle = useCallback(async () => {
    try {
      await signOutFirebase();
      showToast('info', 'Sesión de nube cerrada.');
    } catch {
      showToast('error', 'Error al cerrar sesión.');
    }
  }, [showToast]);

  const applyAction = useCallback(
    (fn: (prev: AppState) => ActionResult, successMessage?: string): boolean => {
      const res = fn(stateRef.current);
      if (!res.ok) {
        showToast('error', res.error || 'No se pudo completar la operación.');
        return false;
      }
      markDirtyCollections(stateRef.current, res.state);
      const nextState =
        firebaseUser && res.state.syncQueue.length === 0
          ? {
              ...res.state,
              syncQueue: [
                {
                  id: `SYNC-${Date.now()}`,
                  timestamp: new Date().toISOString(),
                  action: 'UPSERT_ALL' as const,
                  entity: 'firestore',
                  payload: {},
                  retries: 0,
                },
              ],
            }
          : res.state;
      stateRef.current = nextState;
      setState(nextState);
      if (successMessage) showToast('success', successMessage);
      return true;
    },
    [firebaseUser, markDirtyCollections, showToast]
  );

  const enqueueSyncItem = (prev: AppState, entity: string, payload: unknown) => {
    if (!prev.config.appsScriptUrl && !firebaseUser) return prev.syncQueue;
    return [
      ...prev.syncQueue,
      {
        id: `SYNC-${Date.now()}`,
        timestamp: new Date().toISOString(),
        action: 'UPSERT_ALL' as const,
        entity,
        payload,
        retries: 0,
      },
    ];
  };

  const updateConfig = useCallback(
    (partial: Partial<BusinessConfig>) => {
      dirtyCollectionsRef.current.add('config');
      setState((prev) => {
        const nextConfig = { ...prev.config, ...partial };
        const nextPrev = { ...prev, config: nextConfig };
        return {
          ...nextPrev,
          syncQueue: enqueueSyncItem(nextPrev, 'config', nextConfig),
        };
      });
      showToast('success', 'Configuración actualizada.');
    },
    [firebaseUser, showToast]
  );

  const loadPaletasDemo = useCallback(
    (customName?: string) => {
      for (const key of FIRESTORE_COLLECTIONS) {
        dirtyCollectionsRef.current.add(key);
      }
      setState((prev) => {
        const next = createPaletasDemoState(customName);
        const url = prev.config.appsScriptUrl;
        const nextWithUrl = { ...next, config: { ...next.config, appsScriptUrl: url } };
        return {
          ...nextWithUrl,
          syncQueue: enqueueSyncItem(nextWithUrl, 'reset_demo', {}),
        };
      });
      showToast('info', 'Preset "Negocio de Paletas" cargado con datos de demostración.');
    },
    [firebaseUser, showToast]
  );

  const startBlankBusiness = useCallback(
    (nombreNegocio: string) => {
      for (const key of FIRESTORE_COLLECTIONS) {
        dirtyCollectionsRef.current.add(key);
      }
      setState((prev) => {
        const next = createBlankBusinessState(nombreNegocio);
        const url = prev.config.appsScriptUrl;
        const nextWithUrl = { ...next, config: { ...next.config, appsScriptUrl: url } };
        return {
          ...nextWithUrl,
          syncQueue: enqueueSyncItem(nextWithUrl, 'reset_blank', {}),
        };
      });
      showToast('info', `Espacio limpio creado para "${nombreNegocio}".`);
    },
    [firebaseUser, showToast]
  );

  const lastSyncErrorAtRef = useRef<number>(0);

  const syncNow = useCallback(async () => {
    const current = stateRef.current;
    if (!firebaseUser && !current.config.appsScriptUrl) {
      showToast('info', 'Inicia sesión con Google para tiempo real o configura Google Sheets.');
      return;
    }
    setSyncing(true);
    let ok = true;
    let message = 'Sincronizado en tiempo real con Firestore.';
    const timestamp = new Date().toISOString();

    const dirtyKeys = Array.from(dirtyCollectionsRef.current);

    if (firebaseUser) {
      try {
        await pushStateToFirestore(
          firebaseUser.uid,
          current,
          dirtyKeys.length > 0 ? dirtyKeys : undefined
        );
      } catch (err) {
        ok = false;
        lastSyncErrorAtRef.current = Date.now();
        message = err instanceof Error ? err.message : 'Error sincronizando con Firestore.';
      }
    } else if (current.config.appsScriptUrl) {
      const sheetsRes = await syncWithGoogleSheets(current.config.appsScriptUrl, current);
      if (!sheetsRes.ok) {
        ok = false;
        lastSyncErrorAtRef.current = Date.now();
      }
      message = sheetsRes.message;
    }

    setSyncing(false);
    if (ok) {
      for (const key of dirtyKeys) {
        dirtyCollectionsRef.current.delete(key);
      }
      lastSyncErrorAtRef.current = 0;
      setState((prev) => {
        const next: AppState = {
          ...prev,
          config: { ...prev.config, ultimaSincronizacion: timestamp },
          syncQueue: [],
        };
        stateRef.current = next;
        return next;
      });
      showToast('success', message);

      // Optional non-blocking backup to Google Sheets when Firestore is primary
      if (firebaseUser && current.config.appsScriptUrl) {
        void syncWithGoogleSheets(current.config.appsScriptUrl, current);
      }
    } else {
      showToast('error', message);
    }
  }, [firebaseUser, showToast]);

  const pullingRef = useRef(false);
  const pullFromSheets = useCallback(
    async (silent = false, autoPull = false) => {
      if (!state.config.appsScriptUrl) {
        if (!silent) showToast('error', 'Configura la URL de Google Apps Script primero.');
        return;
      }
      if (autoPull && firebaseUserRef.current) return;
      if (pullingRef.current) return;
      pullingRef.current = true;
      if (!silent) setSyncing(true);
      const res = await fetchFromGoogleSheets(state.config.appsScriptUrl);
      if (!silent) setSyncing(false);
      pullingRef.current = false;

      if (autoPull && firebaseUserRef.current) return;

      if (res.ok && res.data) {
        setState((prev) => {
          if (prev.syncQueue.length > 0) return prev;
          const localImgMap = new Map(prev.products.map((p) => [p.id, p.imagenUrl]));
          const mergedProducts = res.data?.products
            ? res.data.products.map((p) => ({
                ...p,
                imagenUrl:
                  p.imagenUrl !== undefined ? p.imagenUrl : localImgMap.get(p.id),
              }))
            : prev.products;
          return {
            ...prev,
            ...res.data,
            products: mergedProducts,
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

  // Google Sheets fallback polling only when auth is ready AND NOT signed into real-time Firestore
  const didInitialPullRef = useRef(false);
  useEffect(() => {
    if (
      authReady &&
      !firebaseUser &&
      !didInitialPullRef.current &&
      isOnline &&
      state.config.appsScriptUrl &&
      state.syncQueue.length === 0
    ) {
      didInitialPullRef.current = true;
      void pullFromSheets(false, true);
    }
  }, [authReady, firebaseUser, isOnline, state.config.appsScriptUrl, state.syncQueue.length, pullFromSheets]);

  useEffect(() => {
    if (!authReady || firebaseUser || !isOnline || !state.config.appsScriptUrl) return;
    let cancelled = false;
    let timerId: number | undefined;

    const scheduleNext = () => {
      if (cancelled) return;
      timerId = window.setTimeout(async () => {
        if (
          !cancelled &&
          !firebaseUserRef.current &&
          document.visibilityState === 'visible' &&
          !syncing &&
          state.syncQueue.length === 0
        ) {
          await pullFromSheets(true, true);
        }
        scheduleNext();
      }, 2000);
    };

    scheduleNext();
    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [authReady, firebaseUser, isOnline, state.config.appsScriptUrl, state.syncQueue.length, syncing, pullFromSheets]);

  // Auto-flush pending queue immediately to Firestore (and/or Sheets) with error cooldown
  useEffect(() => {
    if (
      isOnline &&
      state.syncQueue.length > 0 &&
      (firebaseUser || state.config.appsScriptUrl) &&
      !syncing &&
      Date.now() - lastSyncErrorAtRef.current > 5000
    ) {
      void syncNow();
    }
  }, [isOnline, state.syncQueue.length, firebaseUser, state.config.appsScriptUrl, syncing, syncNow]);

  const importFullState = useCallback(
    (newState: AppState) => {
      setState((prev) => ({
        ...newState,
        syncQueue: enqueueSyncItem({ ...newState, config: { ...newState.config, appsScriptUrl: prev.config.appsScriptUrl || newState.config.appsScriptUrl } }, 'import', {}),
      }));
      showToast('success', 'Datos importados correctamente.');
    },
    [firebaseUser, showToast]
  );

  return {
    state,
    isOnline,
    syncing,
    firebaseUser,
    authReady,
    loginWithGoogle,
    logoutGoogle,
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
