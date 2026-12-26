import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type { AppState } from '../types/domain';

export const FIRESTORE_COLLECTIONS = [
  'config',
  'categories',
  'products',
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
] as const;

export type FirestoreCollectionKey = (typeof FIRESTORE_COLLECTIONS)[number];

/**
 * Ensures the root workspace document exists for the signed-in user.
 */
export async function ensureWorkspaceDoc(uid: string, nombreNegocio: string): Promise<void> {
  const wsRef = doc(db, 'workspaces', uid);
  try {
    const snap = await getDoc(wsRef);
    if (!snap.exists()) {
      await setDoc(wsRef, {
        ownerUid: uid,
        nombreNegocio: nombreNegocio.slice(0, 120) || 'Rhema Stock',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${uid}`);
  }
}

/**
 * Writes the full AppState into workspaces/{uid}/collections/{colId} using a single atomic batch.
 * Triggers instant real-time onSnapshot updates on all other connected terminals.
 */
export async function pushStateToFirestore(uid: string, state: AppState): Promise<void> {
  await ensureWorkspaceDoc(uid, state.config.nombreNegocio);
  const batch = writeBatch(db);
  const updatedBy = auth.currentUser?.email || state.config.usuarioActual || 'Usuario';

  for (const key of FIRESTORE_COLLECTIONS) {
    const colRef = doc(db, 'workspaces', uid, 'collections', key);
    const value = state[key];
    batch.set(colRef, {
      ownerUid: uid,
      collectionName: key,
      updatedAt: serverTimestamp(),
      updatedBy: updatedBy.slice(0, 120),
      itemsJson: JSON.stringify(value),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${uid}/collections`);
  }
}

/**
 * Subscribes to real-time updates on workspaces/{uid}/collections.
 * Returns an Unsubscribe function.
 */
export function subscribeToFirestoreWorkspace(
  uid: string,
  onRemoteState: (partial: Partial<AppState>, hasRemoteData: boolean) => void
): Unsubscribe {
  const colRef = collection(db, 'workspaces', uid, 'collections');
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
      onRemoteState(partial, true);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, `workspaces/${uid}/collections`)
  );
}
