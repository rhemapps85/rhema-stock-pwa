import React, { useState } from 'react';
import {
  BookOpen,
  Building2,
  Edit2,
  Landmark,
  Layers,
  Plus,
  Sliders,
  Tag,
  Trash2,
  Users,
} from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import { ensureAccountingAccounts, ensureBusinessLines } from '../store/accounting';
import {
  deleteAccount,
  deleteAccountingAccount,
  deleteBusinessLine,
  upsertAccount,
  upsertAccountingAccount,
  upsertBusinessLine,
} from '../store/engine';
import type { ActionResult } from '../store/engine';
import {
  DEFAULT_ACCOUNT_TYPES,
  isCreditCardAccountType,
  type AccountFund,
  type AccountingAccount,
  type AccountingAccountType,
  type AppState,
  type BusinessConfig,
  type BusinessLine,
  type CurrencyCode,
  type UserRole,
} from '../types/domain';

interface Props {
  state: AppState;
  applyAction: (fn: (prev: AppState) => ActionResult, msg?: string) => boolean;
  updateConfig: (partial: Partial<BusinessConfig>) => void;
}

export const ParametrizationModule: React.FC<Props> = ({
  state,
  applyAction,
  updateConfig,
}) => {
  // General business params
  const [nombreNegocio, setNombreNegocio] = useState(state.config.nombreNegocio);
  const [tasaCambio, setTasaCambio] = useState(state.config.tasaCambio);

  // Authorized users
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<UserRole>('Operador');

  // Expense & Income rubros
  const [newGastoRubro, setNewGastoRubro] = useState('');
  const [newGastoAccId, setNewGastoAccId] = useState('ACC-6101');
  const [newIngresoRubro, setNewIngresoRubro] = useState('');
  const [newIngresoAccId, setNewIngresoAccId] = useState('ACC-4201');
  const [newAccountType, setNewAccountType] = useState('');

  // Account modal
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<AccountFund | null>(null);
  const [accountForm, setAccountForm] = useState({
    nombre: '',
    tipo: 'Caja' as AccountFund['tipo'],
    moneda: 'NIO' as CurrencyCode,
    saldoInicial: 0,
    activo: true,
  });

  // Business Lines (Líneas de Negocio)
  const businessLines = ensureBusinessLines(state);
  const [lineModalOpen, setLineModalOpen] = useState(false);
  const [editingLine, setEditingLine] = useState<BusinessLine | null>(null);
  const [lineForm, setLineForm] = useState({
    nombre: '',
    color: '#1E3A8A',
    cuentaInventarioId: 'ACC-1103',
    activo: true,
  });

  const openNewLine = () => {
    setEditingLine(null);
    setLineForm({ nombre: '', color: '#1E3A8A', cuentaInventarioId: 'ACC-1103', activo: true });
    setLineModalOpen(true);
  };

  const openEditLine = (b: BusinessLine) => {
    setEditingLine(b);
    setLineForm({
      nombre: b.nombre,
      color: b.color || '#1E3A8A',
      cuentaInventarioId: b.cuentaInventarioId || 'ACC-1103',
      activo: b.activo,
    });
    setLineModalOpen(true);
  };

  const handleSaveLine = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = applyAction(
      (prev) =>
        upsertBusinessLine(prev, {
          id: editingLine?.id,
          ...lineForm,
        }),
      editingLine ? 'Línea de negocio actualizada.' : 'Línea de negocio creada.'
    );
    if (ok) setLineModalOpen(false);
  };

  const handleDeleteLine = (b: BusinessLine) => {
    if (!window.confirm(`¿Eliminar la línea de negocio "${b.nombre}"?`)) return;
    applyAction((prev) => deleteBusinessLine(prev, b.id), 'Línea de negocio eliminada.');
  };

  // Accounting Chart of Accounts modal
  const accountingAccounts = ensureAccountingAccounts(state);
  const [accChartModalOpen, setAccChartModalOpen] = useState(false);
  const [editingAccChart, setEditingAccChart] = useState<AccountingAccount | null>(null);
  const [accChartForm, setAccChartForm] = useState({
    codigo: '',
    nombre: '',
    tipo: 'Gasto' as AccountingAccountType,
    activo: true,
  });

  const openNewAccChart = () => {
    setEditingAccChart(null);
    setAccChartForm({ codigo: '', nombre: '', tipo: 'Gasto', activo: true });
    setAccChartModalOpen(true);
  };

  const openEditAccChart = (acc: AccountingAccount) => {
    setEditingAccChart(acc);
    setAccChartForm({ codigo: acc.codigo, nombre: acc.nombre, tipo: acc.tipo, activo: acc.activo });
    setAccChartModalOpen(true);
  };

  const handleSaveAccChart = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = applyAction(
      (prev) =>
        upsertAccountingAccount(prev, {
          id: editingAccChart?.id,
          codigo: accChartForm.codigo,
          nombre: accChartForm.nombre,
          tipo: accChartForm.tipo,
          naturaleza:
            accChartForm.tipo === 'Activo' ||
            accChartForm.tipo === 'Costo' ||
            accChartForm.tipo === 'Gasto'
              ? 'Deudora'
              : 'Acreedora',
          sistema: editingAccChart?.sistema,
          activo: accChartForm.activo,
        }),
      editingAccChart ? 'Cuenta contable actualizada.' : 'Cuenta contable creada.'
    );
    if (ok) setAccChartModalOpen(false);
  };

  const openNewAccount = () => {
    setEditingAccount(null);
    setAccountForm({
      nombre: '',
      tipo: 'Caja',
      moneda: 'NIO',
      saldoInicial: 0,
      activo: true,
    });
    setAccountModalOpen(true);
  };

  const openEditAccount = (acc: AccountFund) => {
    setEditingAccount(acc);
    setAccountForm({
      nombre: acc.nombre,
      tipo: acc.tipo,
      moneda: acc.moneda,
      saldoInicial: acc.saldoActual,
      activo: acc.activo,
    });
    setAccountModalOpen(true);
  };

  const handleSaveAccount = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = applyAction(
      (prev) =>
        upsertAccount(prev, {
          id: editingAccount?.id,
          nombre: accountForm.nombre,
          tipo: accountForm.tipo,
          moneda: accountForm.moneda,
          saldoInicial: accountForm.saldoInicial,
          activo: accountForm.activo,
        }),
      editingAccount ? 'Cuenta actualizada.' : 'Cuenta creada correctamente.'
    );
    if (ok) setAccountModalOpen(false);
  };

  const handleDeleteAccount = (acc: AccountFund) => {
    if (!window.confirm(`¿Eliminar la cuenta "${acc.nombre}"? Solo es posible si no tiene movimientos.`)) {
      return;
    }
    applyAction((prev) => deleteAccount(prev, acc.id), 'Cuenta eliminada.');
  };

  const accountTypes =
    state.config.tiposCuenta && state.config.tiposCuenta.length > 0
      ? state.config.tiposCuenta
      : DEFAULT_ACCOUNT_TYPES;

  const addAccountType = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newAccountType.trim();
    if (!clean) return;
    if (accountTypes.some((t) => t.toLowerCase() === clean.toLowerCase())) return;
    updateConfig({ tiposCuenta: [...accountTypes, clean] });
    setNewAccountType('');
  };

  const removeAccountType = (tipo: string) => {
    if (accountTypes.length <= 1) return;
    updateConfig({ tiposCuenta: accountTypes.filter((t) => t !== tipo) });
  };

  const rubroMap = state.config.rubroAccountMap || {};

  const updateRubroAccount = (rubro: string, accountId: string) => {
    updateConfig({
      rubroAccountMap: {
        ...rubroMap,
        [rubro]: accountId,
      },
    });
  };

  const addGastoRubro = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newGastoRubro.trim();
    if (!clean) return;
    if (state.config.rubrosGasto.some((r) => r.toLowerCase() === clean.toLowerCase())) {
      return;
    }
    updateConfig({
      rubrosGasto: [...state.config.rubrosGasto, clean],
      rubroAccountMap: { ...rubroMap, [clean]: newGastoAccId || 'ACC-6101' },
    });
    setNewGastoRubro('');
  };

  const removeGastoRubro = (rubro: string) => {
    const nextMap = { ...rubroMap };
    delete nextMap[rubro];
    updateConfig({
      rubrosGasto: state.config.rubrosGasto.filter((r) => r !== rubro),
      rubroAccountMap: nextMap,
    });
  };

  const addIngresoRubro = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newIngresoRubro.trim();
    if (!clean) return;
    if (state.config.rubrosIngreso.some((r) => r.toLowerCase() === clean.toLowerCase())) {
      return;
    }
    updateConfig({
      rubrosIngreso: [...state.config.rubrosIngreso, clean],
      rubroAccountMap: { ...rubroMap, [clean]: newIngresoAccId || 'ACC-4201' },
    });
    setNewIngresoRubro('');
  };

  const removeIngresoRubro = (rubro: string) => {
    const nextMap = { ...rubroMap };
    delete nextMap[rubro];
    updateConfig({
      rubrosIngreso: state.config.rubrosIngreso.filter((r) => r !== rubro),
      rubroAccountMap: nextMap,
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
          <Sliders className="h-4 w-4 text-[#1E3A8A]" /> Parametrización del Sistema
        </h2>
        <p className="text-xs text-slate-500">
          Centraliza los datos maestros del negocio: parámetros generales, cuentas, categorías de
          ingresos/egresos y usuarios autorizados
        </p>
      </div>

      {/* 1. Parámetros Generales del Negocio */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
          <Building2 className="h-4 w-4 text-[#1E3A8A]" /> Parámetros Generales del Negocio
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Nombre del Negocio</label>
            <input
              value={nombreNegocio}
              onChange={(e) => setNombreNegocio(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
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
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => updateConfig({ nombreNegocio, tasaCambio })}
              className="w-full rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white hover:bg-[#0F172A]"
            >
              Guardar Parámetros
            </button>
          </div>
        </div>
      </div>

      {/* 1.5 Líneas de Negocio */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#1E3A8A]" /> Líneas de Negocio
            </h3>
            <p className="text-xs text-slate-500">
              Define tus líneas reales (ej. Paletas, Ropa, Servicios, Hogar) y su cuenta de inventario para reportes y Caja
            </p>
          </div>
          <button
            type="button"
            onClick={openNewLine}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F172A]"
          >
            <Plus className="h-3.5 w-3.5" /> Nueva Línea de Negocio
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {businessLines.map((bl) => {
            const invAcc = accountingAccounts.find((a) => a.id === bl.cuentaInventarioId);
            return (
              <div
                key={bl.id}
                className={`rounded-xl border p-4 transition-colors ${
                  bl.activo ? 'border-slate-200 bg-slate-50/60' : 'border-slate-200 bg-slate-50 opacity-60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-3 w-3 rounded-full"
                      style={{ backgroundColor: bl.color || '#1E3A8A' }}
                    />
                    <span className="text-[11px] font-semibold text-slate-500 uppercase">
                      {bl.activo ? 'Activa' : 'Inactiva'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditLine(bl)}
                      className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                      title="Editar línea de negocio"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteLine(bl)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Eliminar línea de negocio"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <p className="mt-1 text-sm font-semibold text-slate-900">{bl.nombre}</p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Inventario:{' '}
                  <span className="font-mono font-medium text-slate-700">
                    {invAcc ? `${invAcc.codigo} · ${invAcc.nombre}` : '1103 · General'}
                  </span>
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Cuentas de Caja, Bancos y Billeteras */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Landmark className="h-4 w-4 text-[#1E3A8A]" /> Cuentas de Caja, Bancos y Billeteras
            </h3>
            <p className="text-xs text-slate-500">
              Parametriza las cuentas disponibles para cobros, pagos y transferencias en C$ o $
            </p>
          </div>
          <button
            type="button"
            onClick={openNewAccount}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F172A]"
          >
            <Plus className="h-3.5 w-3.5" /> Nueva Cuenta / Banco
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {state.accounts.map((acc) => (
            <div
              key={acc.id}
              className={`rounded-xl border p-4 transition-colors ${
                acc.activo ? 'border-slate-200 bg-slate-50/60' : 'border-slate-200 bg-slate-50 opacity-60'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-500 uppercase">
                  {acc.tipo} · {acc.activo ? 'Activa' : 'Inactiva'}
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="rounded bg-slate-200/70 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                    {acc.moneda}
                  </span>
                  <button
                    type="button"
                    onClick={() => openEditAccount(acc)}
                    className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                    title="Editar cuenta"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </button>
                  {acc.saldoActual === 0 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteAccount(acc)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Eliminar cuenta sin movimientos"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-1 text-sm font-semibold text-slate-900">{acc.nombre}</p>
              <p className="mt-1 text-xs font-bold text-[#1E3A8A]">
                Saldo: {acc.moneda === 'NIO' ? 'C$' : '$'}{' '}
                {acc.saldoActual.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </p>
            </div>
          ))}
        </div>

        {/* Tipos de Cuenta configurables */}
        <div className="border-t border-slate-100 pt-4 space-y-2.5">
          <div>
            <h4 className="text-xs font-semibold text-slate-800">
              Tipos de Cuenta (Caja, Bancos, Tarjetas de Crédito, etc.)
            </h4>
            <p className="text-[11px] text-slate-500">
              Agrega los tipos disponibles al crear cuentas de caja, bancos o tarjetas
            </p>
          </div>
          <form onSubmit={addAccountType} className="flex flex-wrap gap-2 text-xs">
            <input
              value={newAccountType}
              onChange={(e) => setNewAccountType(e.target.value)}
              placeholder="Nuevo tipo (ej. Tarjeta de Crédito, Cuenta de Ahorro)..."
              className="flex-1 min-w-[200px] rounded-lg border border-slate-200 px-3 py-1.5"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-[#1E3A8A] px-3 py-1.5 font-semibold text-white hover:bg-[#0F172A]"
            >
              <Plus className="h-3.5 w-3.5" /> Agregar Tipo
            </button>
          </form>
          <div className="flex flex-wrap gap-2 text-xs">
            {accountTypes.map((t) => (
              <span
                key={t}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 font-medium text-slate-800"
              >
                {t}
                {accountTypes.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeAccountType(t)}
                    className="text-slate-400 hover:text-rose-600"
                    title={`Eliminar "${t}"`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* 3. Categorías de Ingreso y Egreso (Rubros) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Rubros de Egreso / Gasto */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Tag className="h-4 w-4 text-rose-600" /> Conceptos de Egreso / Gasto (y Cuenta Contable)
            </h3>
            <p className="text-xs text-slate-500">
              Crea conceptos de gasto y asígnales su cuenta contable para Libro Diario y P&amp;L
            </p>
          </div>
          <form onSubmit={addGastoRubro} className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
            <input
              value={newGastoRubro}
              onChange={(e) => setNewGastoRubro(e.target.value)}
              placeholder="Nuevo concepto (ej. Publicidad)..."
              className="sm:col-span-5 rounded-lg border border-slate-200 px-3 py-2"
            />
            <select
              value={newGastoAccId}
              onChange={(e) => setNewGastoAccId(e.target.value)}
              className="sm:col-span-4 rounded-lg border border-slate-200 px-2.5 py-2 bg-white"
            >
              {accountingAccounts
                .filter((a) => a.activo && (a.tipo === 'Gasto' || a.tipo === 'Costo'))
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.codigo} · {a.nombre}
                  </option>
                ))}
            </select>
            <button
              type="submit"
              className="sm:col-span-3 inline-flex items-center justify-center gap-1 rounded-lg bg-[#1E3A8A] px-3 py-2 font-semibold text-white hover:bg-[#0F172A]"
            >
              <Plus className="h-3.5 w-3.5" /> Agregar
            </button>
          </form>
          <div className="space-y-1.5 text-xs max-h-64 overflow-y-auto pr-1">
            {state.config.rubrosGasto.map((r) => (
              <div
                key={r}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5"
              >
                <span className="font-medium text-slate-800 truncate">{r}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <select
                    value={rubroMap[r] || 'ACC-6101'}
                    onChange={(e) => updateRubroAccount(r, e.target.value)}
                    className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 max-w-[180px]"
                    title="Cuenta contable asignada"
                  >
                    {accountingAccounts
                      .filter((a) => a.activo && (a.tipo === 'Gasto' || a.tipo === 'Costo'))
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.codigo} · {a.nombre}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => removeGastoRubro(r)}
                    className="text-slate-400 hover:text-rose-600 p-1"
                    title={`Eliminar "${r}"`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {state.config.rubrosGasto.length === 0 && (
              <p className="text-slate-400">Sin conceptos de gasto configurados.</p>
            )}
          </div>
        </div>

        {/* Rubros de Ingreso */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Tag className="h-4 w-4 text-emerald-600" /> Conceptos de Ingreso (y Cuenta Contable)
            </h3>
            <p className="text-xs text-slate-500">
              Crea conceptos de ingreso y asígnales su cuenta contable (Ingreso o Patrimonio)
            </p>
          </div>
          <form onSubmit={addIngresoRubro} className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
            <input
              value={newIngresoRubro}
              onChange={(e) => setNewIngresoRubro(e.target.value)}
              placeholder="Nuevo concepto (ej. Comisiones)..."
              className="sm:col-span-5 rounded-lg border border-slate-200 px-3 py-2"
            />
            <select
              value={newIngresoAccId}
              onChange={(e) => setNewIngresoAccId(e.target.value)}
              className="sm:col-span-4 rounded-lg border border-slate-200 px-2.5 py-2 bg-white"
            >
              {accountingAccounts
                .filter((a) => a.activo && (a.tipo === 'Ingreso' || a.tipo === 'Patrimonio'))
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.codigo} · {a.nombre}
                  </option>
                ))}
            </select>
            <button
              type="submit"
              className="sm:col-span-3 inline-flex items-center justify-center gap-1 rounded-lg bg-[#1E3A8A] px-3 py-2 font-semibold text-white hover:bg-[#0F172A]"
            >
              <Plus className="h-3.5 w-3.5" /> Agregar
            </button>
          </form>
          <div className="space-y-1.5 text-xs max-h-64 overflow-y-auto pr-1">
            {state.config.rubrosIngreso.map((r) => {
              const lower = r.toLowerCase();
              const defaultId =
                lower.includes('aporte') || lower.includes('capital') ? 'ACC-3101' : 'ACC-4201';
              return (
                <div
                  key={r}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5"
                >
                  <span className="font-medium text-slate-800 truncate">{r}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <select
                      value={rubroMap[r] || defaultId}
                      onChange={(e) => updateRubroAccount(r, e.target.value)}
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 max-w-[180px]"
                      title="Cuenta contable asignada"
                    >
                      {accountingAccounts
                        .filter((a) => a.activo && (a.tipo === 'Ingreso' || a.tipo === 'Patrimonio'))
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.codigo} · {a.nombre}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => removeIngresoRubro(r)}
                      className="text-slate-400 hover:text-rose-600 p-1"
                      title={`Eliminar "${r}"`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
            {state.config.rubrosIngreso.length === 0 && (
              <p className="text-slate-400">Sin conceptos de ingreso configurados.</p>
            )}
          </div>
        </div>
      </div>

      {/* 4. Usuarios Autorizados y Roles */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Users className="h-4 w-4 text-[#1E3A8A]" /> Usuarios y Roles (Equipo en Tiempo Real)
            </h3>
            <p className="text-xs text-slate-500">
              Agrega los correos de Google que pueden acceder a esta base de datos en Firestore y su
              rol asignado
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700">
            Propietario: rhemapps85@gmail.com
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs border-b border-slate-100 pb-4">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Usuario Activo (Sesión)</label>
            <input
              value={state.config.usuarioActual}
              onChange={(e) => updateConfig({ usuarioActual: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Rol Local</label>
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

      {/* Account Create / Edit Modal */}
      <Modal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        title={editingAccount ? 'Editar Cuenta / Caja' : 'Nueva Cuenta de Caja o Banco'}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveAccount} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Nombre *</label>
            <input
              required
              value={accountForm.nombre}
              onChange={(e) => setAccountForm((f) => ({ ...f, nombre: e.target.value }))}
              placeholder="Ej. Caja Chica, Banco BAC $"
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tipo</label>
              <select
                value={accountForm.tipo}
                onChange={(e) =>
                  setAccountForm((f) => ({ ...f, tipo: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                {accountTypes.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
                {!accountTypes.includes(accountForm.tipo) && (
                  <option value={accountForm.tipo}>{accountForm.tipo}</option>
                )}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Moneda</label>
              <select
                disabled={Boolean(editingAccount)}
                value={accountForm.moneda}
                onChange={(e) =>
                  setAccountForm((f) => ({ ...f, moneda: e.target.value as CurrencyCode }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 disabled:bg-slate-100"
              >
                <option value="NIO">Córdoba (C$)</option>
                <option value="USD">Dólar ($)</option>
              </select>
            </div>
          </div>
          {(!editingAccount || editingAccount.saldoActual === 0) && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                {isCreditCardAccountType(accountForm.tipo)
                  ? `Deuda Inicial (${accountForm.moneda})`
                  : `Saldo Inicial (${accountForm.moneda})`}
              </label>
              <input
                type="number"
                step="0.01"
                value={accountForm.saldoInicial}
                onChange={(e) =>
                  setAccountForm((f) => ({ ...f, saldoInicial: Number(e.target.value) }))
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
              {isCreditCardAccountType(accountForm.tipo) && (
                <p className="mt-1 text-xs text-amber-700">
                  Para Tarjeta de Crédito, ingresa tu deuda actual (se registrará como pasivo en{' '}
                  <span className="font-semibold">2102</span> y no afectará la Liquidez en Caja).
                </p>
              )}
            </div>
          )}
          <label className="flex items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              checked={accountForm.activo}
              onChange={(e) => setAccountForm((f) => ({ ...f, activo: e.target.checked }))}
            />
            Cuenta activa para operaciones
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAccountModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white"
            >
              Guardar Cuenta
            </button>
          </div>
        </form>
      </Modal>

      {/* Catálogo de Cuentas Contables */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[#1E3A8A]" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Catálogo de Cuentas Contables
              </h3>
              <p className="text-xs text-slate-500">
                Plan de cuentas usado en Libro Diario, Libro Mayor y Estados Financieros
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={openNewAccChart}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F172A]"
          >
            <Plus className="h-3.5 w-3.5" /> Nueva Cuenta Contable
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-2 pr-3">Código</th>
                <th className="py-2 px-3">Nombre</th>
                <th className="py-2 px-3">Tipo</th>
                <th className="py-2 px-3">Naturaleza</th>
                <th className="py-2 pl-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {accountingAccounts.map((acc) => (
                <tr key={acc.id} className="hover:bg-slate-50/70">
                  <td className="py-2 pr-3 font-mono font-semibold text-slate-800">{acc.codigo}</td>
                  <td className="py-2 px-3 font-medium text-slate-900">
                    {acc.nombre}
                    {acc.sistema && (
                      <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                        Sistema
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-slate-600">{acc.tipo}</td>
                  <td className="py-2 px-3 text-slate-600">{acc.naturaleza}</td>
                  <td className="py-2 pl-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditAccChart(acc)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <Edit2 className="h-3 w-3" /> Editar
                      </button>
                      {(!acc.sistema ||
                        ['ACC-4103', 'ACC-4104', 'ACC-5102', 'ACC-5103'].includes(acc.id)) && (
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              window.confirm(
                                `¿Eliminar la cuenta contable "${acc.codigo} · ${acc.nombre}"?`
                              )
                            ) {
                              applyAction(
                                (prev) => deleteAccountingAccount(prev, acc.id),
                                'Cuenta contable eliminada.'
                              );
                            }
                          }}
                          className="rounded-md p-1 text-rose-500 hover:bg-rose-50"
                          title="Eliminar cuenta contable sin movimientos"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Cuenta Contable */}
      <Modal
        open={accChartModalOpen}
        onClose={() => setAccChartModalOpen(false)}
        title={editingAccChart ? 'Editar Cuenta Contable' : 'Nueva Cuenta Contable'}
      >
        <form onSubmit={handleSaveAccChart} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Código</label>
              <input
                type="text"
                required
                value={accChartForm.codigo}
                onChange={(e) => setAccChartForm((f) => ({ ...f, codigo: e.target.value }))}
                placeholder="Ej. 6103"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tipo</label>
              <select
                value={accChartForm.tipo}
                onChange={(e) =>
                  setAccChartForm((f) => ({ ...f, tipo: e.target.value as AccountingAccountType }))
                }
                disabled={Boolean(editingAccChart?.sistema)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white disabled:bg-slate-100"
              >
                <option value="Activo">Activo (Deudora)</option>
                <option value="Pasivo">Pasivo (Acreedora)</option>
                <option value="Patrimonio">Patrimonio (Acreedora)</option>
                <option value="Ingreso">Ingreso (Acreedora)</option>
                <option value="Costo">Costo (Deudora)</option>
                <option value="Gasto">Gasto (Deudora)</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Nombre de Cuenta</label>
            <input
              type="text"
              required
              value={accChartForm.nombre}
              onChange={(e) => setAccChartForm((f) => ({ ...f, nombre: e.target.value }))}
              placeholder="Ej. Publicidad y Marketing"
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <label className="flex items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              checked={accChartForm.activo}
              onChange={(e) => setAccChartForm((f) => ({ ...f, activo: e.target.checked }))}
            />
            Cuenta activa
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAccChartModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white"
            >
              Guardar Cuenta Contable
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Línea de Negocio */}
      <Modal
        open={lineModalOpen}
        onClose={() => setLineModalOpen(false)}
        title={editingLine ? 'Editar Línea de Negocio' : 'Nueva Línea de Negocio'}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveLine} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="sm:col-span-3">
              <label className="block font-medium text-slate-700 mb-1">Nombre *</label>
              <input
                type="text"
                required
                value={lineForm.nombre}
                onChange={(e) => setLineForm((f) => ({ ...f, nombre: e.target.value }))}
                placeholder="Ej. Heladería / Paletas, Ropa, Servicios, Hogar"
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Color</label>
              <input
                type="color"
                value={lineForm.color}
                onChange={(e) => setLineForm((f) => ({ ...f, color: e.target.value }))}
                className="h-9 w-full rounded-lg border border-slate-200 p-1 bg-white cursor-pointer"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Cuenta Contable de Inventario (para Balance General)
            </label>
            <select
              value={lineForm.cuentaInventarioId}
              onChange={(e) =>
                setLineForm((f) => ({ ...f, cuentaInventarioId: e.target.value }))
              }
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
            >
              {accountingAccounts
                .filter((a) => a.activo && a.tipo === 'Activo')
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.codigo} · {a.nombre}
                  </option>
                ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-500">
              Ventas (4101), Costos (5101) y Gastos (6101) se separan automáticamente por esta línea.
            </p>
          </div>
          <label className="flex items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              checked={lineForm.activo}
              onChange={(e) => setLineForm((f) => ({ ...f, activo: e.target.checked }))}
            />
            Línea activa
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setLineModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white"
            >
              Guardar Línea
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
