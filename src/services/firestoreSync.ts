import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type { AppState, TeamMember, UserRole } from '../types/domain';

export const OWNER_ADMIN_EMAIL = 'rhemapps85@gmail.com';
export const SHARED_WORKSPACE_ID = 'main';

export const FIRESTORE_COLLECTIONS = [
  'config',
  'businessLines',
  'categories',
  'products',
  'contacts',
  'movements',
  'accounts',
  'purchases',
  'orders',
  'sales',
  'receivables',
  'receivablePayments',
  'payables',
  'payablePayments',
  'cashFlow',
  'monthlyCloses',
  'auditLog',
  'accountingAccounts',
  'journalEntries',
] as const;

export type FirestoreCollectionKey = (typeof FIRESTORE_COLLECTIONS)[number];

function buildTeamPayload(equipo: TeamMember[] = []) {
  const clean = equipo
    .map((m) => ({ email: m.email.trim().toLowerCase(), rol: m.rol }))
    .filter((m) => m.email.includes('@') && m.email !== OWNER_ADMIN_EMAIL);

  const invitedEmails = Array.from(new Set(clean.map((m) => m.email))).slice(0, 50);
  const memberRoles: Record<string, UserRole> = {};
  for (const m of clean) {
    memberRoles[m.email] = m.rol;
  }
  return { invitedEmails, memberRoles };
}

/**
 * Ensures the shared workspace document (workspaces/main) exists and syncs team permissions
 * when the owner admin is signed in.
 */
export async function ensureSharedWorkspaceDoc(
  uid: string,
  state: AppState
): Promise<string> {
  const wsRef = doc(db, 'workspaces', SHARED_WORKSPACE_ID);
  const userEmail = (auth.currentUser?.email || '').toLowerCase();
  const isOwnerAdmin = userEmail === OWNER_ADMIN_EMAIL;

  try {
    const snap = await getDoc(wsRef);
    if (!snap.exists()) {
      if (!isOwnerAdmin) {
        throw new Error(
          `El espacio compartido aún no ha sido inicializado por el administrador (${OWNER_ADMIN_EMAIL}).`
        );
      }
      const { invitedEmails, memberRoles } = buildTeamPayload(state.config.equipoAutorizado);
      await setDoc(wsRef, {
        ownerUid: uid,
        nombreNegocio: (state.config.nombreNegocio || 'Rhema Stock').slice(0, 120),
        invitedEmails,
        memberRoles,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return uid;
    }

    const wsData = snap.data();
    const ownerUid = String(wsData.ownerUid || uid);

    if (isOwnerAdmin) {
      const { invitedEmails, memberRoles } = buildTeamPayload(state.config.equipoAutorizado);
      await setDoc(
        wsRef,
        {
          ownerUid,
          nombreNegocio: (state.config.nombreNegocio || 'Rhema Stock').slice(0, 120),
          invitedEmails,
          memberRoles,
          createdAt: wsData.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }

    return ownerUid;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${SHARED_WORKSPACE_ID}`);
  }
}

/**
 * Migrates legacy per-UID workspace data (workspaces/{uid}/collections) to workspaces/main/collections
 * if workspaces/main is empty and legacy data exists.
 */
export async function migrateLegacyWorkspaceIfNeeded(uid: string): Promise<Partial<AppState> | null> {
  const userEmail = (auth.currentUser?.email || '').toLowerCase();
  if (userEmail !== OWNER_ADMIN_EMAIL) return null;

  try {
    const mainColsSnap = await getDocs(collection(db, 'workspaces', SHARED_WORKSPACE_ID, 'collections'));
    if (!mainColsSnap.empty) return null;

    const legacySnap = await getDocs(collection(db, 'workspaces', uid, 'collections'));
    if (legacySnap.empty) return null;

    const partial: Partial<AppState> = {};
    legacySnap.forEach((d) => {
      const data = d.data();
      const key = d.id as FirestoreCollectionKey;
      if (typeof data.itemsJson === 'string' && FIRESTORE_COLLECTIONS.includes(key)) {
        try {
          (partial as Record<string, unknown>)[key] = JSON.parse(data.itemsJson);
        } catch {
          // ignore
        }
      }
    });
    return partial;
  } catch {
    return null;
  }
}

/**
 * Writes the full AppState into workspaces/main/collections/{colId} using an atomic batch.
 */
export async function pushStateToFirestore(
  uid: string,
  state: AppState,
  dirtyKeys?: FirestoreCollectionKey[]
): Promise<void> {
  const ownerUid = await ensureSharedWorkspaceDoc(uid, state);
  const batch = writeBatch(db);
  const updatedBy = auth.currentUser?.email || state.config.usuarioActual || 'Usuario';
  const keysToWrite =
    dirtyKeys && dirtyKeys.length > 0 ? dirtyKeys : FIRESTORE_COLLECTIONS;

  for (const key of keysToWrite) {
    const colRef = doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'collections', key);
    const value = state[key] ?? [];
    batch.set(colRef, {
      ownerUid,
      collectionName: key,
      updatedAt: serverTimestamp(),
      updatedBy: updatedBy.slice(0, 120),
      itemsJson: JSON.stringify(value),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${SHARED_WORKSPACE_ID}/collections`);
  }
}

/**
 * Subscribes to real-time updates on workspaces/main/collections and resolves the user's role.
 */
export function subscribeToFirestoreWorkspace(
  userEmail: string,
  onRemoteState: (
    partial: Partial<AppState>,
    hasRemoteData: boolean,
    resolvedRole?: UserRole
  ) => void,
  onAccessDenied: (message: string) => void
): Unsubscribe {
  const colRef = collection(db, 'workspaces', SHARED_WORKSPACE_ID, 'collections');
  return onSnapshot(
    colRef,
    (snapshot) => {
      if (snapshot.empty) {
        onRemoteState({}, false);
        return;
      }
      const partial: Partial<AppState> = {};
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        const key = docSnap.id as FirestoreCollectionKey;
        if (typeof data.itemsJson === 'string' && FIRESTORE_COLLECTIONS.includes(key)) {
          try {
            (partial as Record<string, unknown>)[key] = JSON.parse(data.itemsJson);
          } catch {
            // ignore malformed JSON
          }
        }
      });

      const cleanEmail = userEmail.toLowerCase();
      let resolvedRole: UserRole = 'Solo lectura';
      if (cleanEmail === OWNER_ADMIN_EMAIL) {
        resolvedRole = 'Administrador';
      } else {
        const team = partial.config?.equipoAutorizado || [];
        const found = team.find((m) => m.email.trim().toLowerCase() === cleanEmail);
        if (found) resolvedRole = found.rol;
      }

      onRemoteState(partial, true, resolvedRole);
    },
    (err) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Missing or insufficient permissions')) {
        onAccessDenied(
          `Tu correo (${userEmail}) no está autorizado en este negocio. Pide al Administrador (${OWNER_ADMIN_EMAIL}) que te agregue en Configuración → Usuarios Autorizados.`
        );
        return;
      }
      handleFirestoreError(err, OperationType.LIST, `workspaces/${SHARED_WORKSPACE_ID}/collections`);
    }
  );
}
