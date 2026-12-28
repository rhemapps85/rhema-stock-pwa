import React, { useRef, useState } from 'react';
import { Cloud, Download, Moon, RefreshCw, ShieldCheck, Sparkles, Sun, Trash2, Upload, Users } from 'lucide-react';
import type { AppState, BusinessConfig, CurrencyCode, UserRole } from '../types/domain';
import { FONT_SCALE_OPTIONS, type FontScale } from '../utils/fontScale';
import { formatDateTimeNI } from '../utils/formatters';
import type { ThemeMode } from '../utils/theme';

interface Props {
  state: AppState;
  syncing: boolean;
  fontScale: FontScale;
  onFontScaleChange: (scale: FontScale) => void;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  updateConfig: (partial: Partial<BusinessConfig>) => void;
  loadPaletasDemo: (name?: string) => void;
  startBlankBusiness: (name: string) => void;
  syncNow: () => Promise<void>;
  pullFromSheets: () => Promise<void>;
  importFullState: (s: AppState) => void;
}

export const SettingsAuditModule: React.FC<Props> = ({
  state,
  syncing,
  fontScale,
  onFontScaleChange,
  theme,
  onThemeChange,
  updateConfig,
  loadPaletasDemo,
  startBlankBusiness,
  syncNow,
  pullFromSheets,
  importFullState,
}) => {
  const [nombreNegocio, setNombreNegocio] = useState(state.config.nombreNegocio);
  const [tasaCambio, setTasaCambio] = useState(state.config.tasaCambio);
  const [appsScriptUrl, setAppsScriptUrl] = useState(state.config.appsScriptUrl);
  const [blankName, setBlankName] = useState('Mi Negocio Comercial');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<UserRole>('Operador');
  const fileRef = useRef<HTMLInputElement>(null);

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rhema-stock-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportProductsCsv = () => {
    const headers = [
      'ID',
      'SKU',
      'Nombre',
      'CategoriaID',
      'Unidad',
      'CostoNIO',
      'PrecioVentaNIO',
      'StockActual',
      'StockMinimo',
      'Activo',
    ];
    const rows = state.products.map((p) =>
      [
        p.id,
        p.sku,
        `"${p.nombre.replace(/"/g, '""')}"`,
        p.categoriaId,
        p.unidad,
        p.costoUnitarioNIO,
        p.precioVentaNIO,
        p.stockActual,
        p.stockMinimo,
        p.activo,
      ].join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `productos-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as AppState;
        if (parsed && parsed.config && Array.isArray(parsed.products)) {
          importFullState(parsed);
        }
      } catch {
        alert('Archivo JSON inválido.');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6">
      {/* Business & Currency Config */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">
            Identidad, Moneda y Roles
          </h3>
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nombre del Negocio</label>
              <input
                value={nombreNegocio}
                onChange={(e) => setNombreNegocio(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Tasa de Cambio (1 USD = C$)
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min="1"
                  value={tasaCambio}
                  onChange={(e) => setTasaCambio(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Moneda Base de Reportes
                </label>
                <select
                  value={state.config.monedaBaseReportes}
                  onChange={(e) =>
                    updateConfig({ monedaBaseReportes: e.target.value as CurrencyCode })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                >
                  <option value="NIO">Córdoba (C$)</option>
                  <option value="USD">Dólar ($)</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Usuario Activo</label>
                <input
                  value={state.config.usuarioActual}
                  onChange={(e) => updateConfig({ usuarioActual: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Rol de Acceso</label>
                <select
                  value={state.config.rolActual}
                  onChange={(e) => updateConfig({ rolActual: e.target.value as UserRole })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                >
                  <option value="Administrador">Administrador</option>
                  <option value="Operador">Operador / Vendedor</option>
                  <option value="Solo lectura">Solo lectura</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1.5">
                Tamaño de letra (accesibilidad en este dispositivo)
              </label>
              <div className="grid grid-cols-3 gap-2">
                {FONT_SCALE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onFontScaleChange(opt.value)}
                    className={`rounded-lg border px-3 py-2 font-semibold transition-colors ${
                      fontScale === opt.value
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {opt.shortLabel} · {opt.label.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1.5">
                Tema visual en este dispositivo
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onThemeChange('light')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 font-semibold transition-colors ${
                    theme === 'light'
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" /> Tema Claro
                </button>
                <button
                  type="button"
                  onClick={() => onThemeChange('dark')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 font-semibold transition-colors ${
                    theme === 'dark'
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" /> Tema Oscuro
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => updateConfig({ nombreNegocio, tasaCambio })}
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white hover:bg-[#0F172A]"
            >
              Guardar Configuración General
            </button>
          </div>
        </div>

        {/* Google Sheets Sync & Presets */}
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Cloud className="h-4 w-4 text-[#1E3A8A]" /> Backend Gratuito (Google Sheets)
              </h3>
              <span className="text-[11px] text-slate-500">
                Cola pendiente: <strong>{state.syncQueue.length}</strong>
              </span>
            </div>
            <input
              value={appsScriptUrl}
              onChange={(e) => setAppsScriptUrl(e.target.value)}
              placeholder="https://script.google.com/macros/s/.../exec"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-[11px]"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => updateConfig({ appsScriptUrl })}
                className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
              >
                Guardar URL
              </button>
              <button
                type="button"
                disabled={syncing}
                onClick={() => void syncNow()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-3 py-1.5 font-semibold text-white disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                Enviar a Sheets
              </button>
              <button
                type="button"
                disabled={syncing}
                onClick={() => void pullFromSheets()}
                className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
              >
                Cargar desde Sheets
              </button>
            </div>
            {state.config.ultimaSincronizacion && (
              <p className="text-[11px] text-slate-400">
                Última sincronización: {formatDateTimeNI(state.config.ultimaSincronizacion)}
              </p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#1E3A8A]" /> Presets y Respaldo CSV/JSON
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => loadPaletasDemo()}
                className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 font-semibold text-[#1E3A8A] hover:bg-blue-100"
              >
                Restaurar Preset: Negocio de Paletas
              </button>
              <button
                type="button"
                onClick={exportJson}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> Exportar JSON
              </button>
              <button
                type="button"
                onClick={exportProductsCsv}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> Plantilla CSV Productos
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
              >
                <Upload className="h-3.5 w-3.5" /> Importar JSON
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={handleImportJson}
              />
            </div>
            <div className="flex gap-2 pt-2 border-t border-slate-100">
              <input
                value={blankName}
                onChange={(e) => setBlankName(e.target.value)}
                placeholder="Nombre para negocio nuevo en blanco..."
                className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5"
              />
              <button
                type="button"
                onClick={() => startBlankBusiness(blankName)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
              >
                Iniciar Comercio en Blanco
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Authorized Team Members */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Users className="h-4 w-4 text-[#1E3A8A]" /> Usuarios Autorizados (Equipo en Tiempo Real)
            </h3>
            <p className="text-xs text-slate-500">
              Agrega los correos de Google que pueden acceder a esta misma base de datos en Firestore y su rol asignado
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700">
            Propietario: rhemapps85@gmail.com
          </span>
        </div>

        {state.config.rolActual === 'Administrador' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = memberEmail.trim().toLowerCase();
              if (!clean || !clean.includes('@') || clean === 'rhemapps85@gmail.com') return;
              const current = state.config.equipoAutorizado || [];
              const filtered = current.filter((m) => m.email.toLowerCase() !== clean);
              updateConfig({
                equipoAutorizado: [...filtered, { email: clean, rol: memberRole }],
              });
              setMemberEmail('');
            }}
            className="flex flex-wrap gap-2 text-xs"
          >
            <input
              type="email"
              required
              value={memberEmail}
              onChange={(e) => setMemberEmail(e.target.value)}
              placeholder="Correo Google del colaborador (ej. caja1@gmail.com)"
              className="flex-1 min-w-[220px] rounded-lg border border-slate-200 px-3 py-2"
            />
            <select
              value={memberRole}
              onChange={(e) => setMemberRole(e.target.value as UserRole)}
              className="rounded-lg border border-slate-200 px-3 py-2"
            >
              <option value="Operador">Operador / Vendedor</option>
              <option value="Solo lectura">Solo lectura</option>
              <option value="Administrador">Administrador</option>
            </select>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white hover:bg-[#0F172A]"
            >
              Autorizar Correo
            </button>
          </form>
        )}

        <div className="space-y-2 text-xs">
          {(state.config.equipoAutorizado || []).length === 0 ? (
            <p className="text-slate-400">
              No hay correos adicionales autorizados todavía. Solo el propietario tiene acceso.
            </p>
          ) : (
            (state.config.equipoAutorizado || []).map((m) => (
              <div
                key={m.email}
                className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2"
              >
                <div>
                  <span className="font-medium text-slate-800">{m.email}</span>
                  <span className="ml-2 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-[#1E3A8A]">
                    {m.rol}
                  </span>
                </div>
                {state.config.rolActual === 'Administrador' && (
                  <button
                    type="button"
                    onClick={() =>
                      updateConfig({
                        equipoAutorizado: (state.config.equipoAutorizado || []).filter(
                          (x) => x.email !== m.email
                        ),
                      })
                    }
                    className="rounded p-1 text-rose-500 hover:bg-rose-50"
                    title="Revocar acceso"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Audit Log */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-3 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#1E3A8A]" /> Bitácora de Auditoría
        </h3>
        <div className="overflow-x-auto max-h-80">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-2 pr-3">Fecha</th>
                <th className="py-2 px-3">Usuario / Rol</th>
                <th className="py-2 px-3">Módulo</th>
                <th className="py-2 px-3">Acción</th>
                <th className="py-2 pl-3">Detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state.auditLog.map((a) => (
                <tr key={a.id}>
                  <td className="py-2 pr-3 text-slate-500">{formatDateTimeNI(a.fecha)}</td>
                  <td className="py-2 px-3 font-medium text-slate-800">
                    {a.usuario} <span className="text-[10px] text-slate-400">({a.rol})</span>
                  </td>
                  <td className="py-2 px-3 text-slate-600">{a.modulo}</td>
                  <td className="py-2 px-3 font-mono text-[11px] text-[#1E3A8A]">{a.accion}</td>
                  <td className="py-2 pl-3 text-slate-600">{a.detalle}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
