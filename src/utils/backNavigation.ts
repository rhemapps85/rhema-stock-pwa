type BackLayer = {
  id: string;
  onBack: () => void;
};

let seq = 0;
const layers: BackLayer[] = [];
const poppedByBrowser = new Set<string>();
let ignoreNextPopCount = 0;
let listenerAttached = false;
let guardEnabled = false;
let exitConfirmVisible = false;
let onRequestExitConfirm: (() => void) | null = null;
let onForceExit: (() => void) | null = null;

function handlePopState() {
  if (ignoreNextPopCount > 0) {
    ignoreNextPopCount -= 1;
    return;
  }

  // 1. Cerrar el modal o drawer más reciente si hay alguno abierto
  if (layers.length > 0) {
    const top = layers.pop()!;
    poppedByBrowser.add(top.id);
    top.onBack();
    return;
  }

  // 2. En cualquier pantalla sin modales abiertos: pedir confirmación de salida
  if (!guardEnabled) return;

  if (exitConfirmVisible) {
    // Si el usuario vuelve a dar atrás con el diálogo de salida ya abierto, salir
    guardEnabled = false;
    exitConfirmVisible = false;
    onForceExit?.();
    try {
      window.history.back();
      window.close();
    } catch {
      // ignore
    }
    return;
  }

  // Retener la pantalla actual volviendo a empujar el centinela y mostrar confirmación
  try {
    window.history.pushState({ rhemaRootGuard: true }, '');
  } catch {
    // ignore
  }
  onRequestExitConfirm?.();
}

function ensureListener() {
  if (listenerAttached || typeof window === 'undefined') return;
  window.addEventListener('popstate', handlePopState);
  listenerAttached = true;
}

export function initRootBackGuard(
  requestExitConfirm: () => void,
  forceExit?: () => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  ensureListener();
  onRequestExitConfirm = requestExitConfirm;
  onForceExit = forceExit || null;
  guardEnabled = true;

  try {
    const st = window.history.state as Record<string, unknown> | null;
    if (!st || !st.rhemaRootGuard) {
      window.history.replaceState({ rhemaBase: true }, '');
      window.history.pushState({ rhemaRootGuard: true }, '');
    }
  } catch {
    // ignore
  }

  return () => {
    guardEnabled = false;
    onRequestExitConfirm = null;
    onForceExit = null;
  };
}

export function setExitConfirmVisible(visible: boolean): void {
  exitConfirmVisible = visible;
}

export function confirmExitApp(): void {
  guardEnabled = false;
  exitConfirmVisible = false;
  try {
    // Retrocede las 2 entradas centinela (rhemaRootGuard + rhemaBase) para salir de la app/pestaña
    window.history.go(-2);
    window.close();
  } catch {
    // ignore
  }
}

export function pushBackLayer(onBack: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  ensureListener();

  const id = `layer-${++seq}`;
  layers.push({ id, onBack });
  try {
    window.history.pushState({ rhemaBackLayer: id }, '');
  } catch {
    // ignore
  }

  return () => {
    if (poppedByBrowser.has(id)) {
      poppedByBrowser.delete(id);
      return;
    }
    const idx = layers.findIndex((l) => l.id === id);
    if (idx !== -1) {
      layers.splice(idx, 1);
      ignoreNextPopCount += 1;
      try {
        window.history.back();
      } catch {
        ignoreNextPopCount = Math.max(0, ignoreNextPopCount - 1);
      }
    }
  };
}
