import type { AppState } from '../types/domain';

export interface SyncResult {
  ok: boolean;
  message: string;
  timestamp: string;
}

/**
 * Sends a snapshot or queued mutations to the Google Apps Script Web App.
 * Uses text/plain to avoid CORS preflight issues with Google Apps Script Web Apps.
 */
export async function syncWithGoogleSheets(
  appsScriptUrl: string,
  state: AppState
): Promise<SyncResult> {
  const timestamp = new Date().toISOString();
  if (!appsScriptUrl || !appsScriptUrl.startsWith('https://')) {
    return {
      ok: false,
      message: 'URL de Google Apps Script no configurada.',
      timestamp,
    };
  }

  if (!navigator.onLine) {
    return {
      ok: false,
      message: 'Sin conexión a internet. Cambios guardados en la cola local.',
      timestamp,
    };
  }

  try {
    const response = await fetch(appsScriptUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({
        action: 'SYNC_STATE',
        timestamp,
        payload: {
          config: state.config,
          categories: state.categories,
          products: state.products,
          movements: state.movements,
          accounts: state.accounts,
          purchases: state.purchases,
          orders: state.orders,
          sales: state.sales,
          receivables: state.receivables,
          receivablePayments: state.receivablePayments,
          payables: state.payables,
          payablePayments: state.payablePayments,
          cashFlow: state.cashFlow,
          monthlyCloses: state.monthlyCloses,
          auditLog: state.auditLog,
        },
      }),
    });

    if (!response.ok) {
      return {
        ok: false,
        message: `Error HTTP ${response.status} al sincronizar con Google Sheets.`,
        timestamp,
      };
    }

    const data = await response.json().catch(() => ({ status: 'ok' }));
    if (data.error) {
      return {
        ok: false,
        message: data.error,
        timestamp,
      };
    }

    return {
      ok: true,
      message: 'Sincronización completada con Google Sheets.',
      timestamp,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Error de red al sincronizar.',
      timestamp,
    };
  }
}

export async function fetchFromGoogleSheets(appsScriptUrl: string): Promise<{
  ok: boolean;
  data?: Partial<AppState>;
  message: string;
}> {
  if (!appsScriptUrl || !appsScriptUrl.startsWith('https://')) {
    return { ok: false, message: 'URL de Google Apps Script inválida.' };
  }
  try {
    const res = await fetch(`${appsScriptUrl}?action=GET_STATE`);
    if (!res.ok) {
      return { ok: false, message: `Error HTTP ${res.status}` };
    }
    const json = await res.json();
    if (json.error) {
      return { ok: false, message: json.error };
    }
    return { ok: true, data: json.data, message: 'Datos cargados desde Google Sheets.' };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'No se pudo conectar con Google Sheets.',
    };
  }
}
