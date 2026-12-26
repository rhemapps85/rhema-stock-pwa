import React, { useMemo, useState } from 'react';
import { Edit2, Mail, MapPin, Phone, Plus, Search, Trash2, Users } from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import { deleteContact, upsertContact } from '../store/engine';
import type { ActionResult } from '../store/engine';
import type { AppState, Contact } from '../types/domain';
import { formatMoney } from '../utils/formatters';

interface Props {
  state: AppState;
  applyAction: (fn: (prev: AppState) => ActionResult, msg?: string) => boolean;
}

type FilterTab = 'ALL' | 'Cliente' | 'Proveedor';

export const ContactsModule: React.FC<Props> = ({ state, applyAction }) => {
  const [tab, setTab] = useState<FilterTab>('ALL');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [form, setForm] = useState({
    tipo: 'Cliente' as Contact['tipo'],
    nombre: '',
    identificacion: '',
    telefono: '',
    correo: '',
    direccion: '',
    notas: '',
    activo: true,
  });

  const contacts = state.contacts || [];
  const { monedaBaseReportes: cur, tasaCambio: rate } = state.config;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      if (tab === 'Cliente' && c.tipo === 'Proveedor') return false;
      if (tab === 'Proveedor' && c.tipo === 'Cliente') return false;
      if (
        q &&
        !c.nombre.toLowerCase().includes(q) &&
        !(c.telefono || '').toLowerCase().includes(q) &&
        !(c.identificacion || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [contacts, tab, search]);

  const openNew = () => {
    setEditing(null);
    setForm({
      tipo: tab === 'Proveedor' ? 'Proveedor' : 'Cliente',
      nombre: '',
      identificacion: '',
      telefono: '',
      correo: '',
      direccion: '',
      notas: '',
      activo: true,
    });
    setModalOpen(true);
  };

  const openEdit = (c: Contact) => {
    setEditing(c);
    setForm({
      tipo: c.tipo,
      nombre: c.nombre,
      identificacion: c.identificacion || '',
      telefono: c.telefono || '',
      correo: c.correo || '',
      direccion: c.direccion || '',
      notas: c.notas || '',
      activo: c.activo,
    });
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = applyAction(
      (prev) =>
        upsertContact(prev, {
          id: editing?.id,
          ...form,
        }),
      editing ? 'Contacto actualizado.' : 'Contacto registrado.'
    );
    if (ok) setModalOpen(false);
  };

  const getStats = (c: Contact) => {
    const totalVentas = state.sales
      .filter((s) => s.cliente.toLowerCase() === c.nombre.toLowerCase())
      .reduce((acc, s) => acc + s.totalNIO, 0);
    const porCobrar = state.receivables
      .filter((r) => r.estado !== 'Pagada' && r.cliente.toLowerCase() === c.nombre.toLowerCase())
      .reduce((acc, r) => acc + r.saldoPendienteNIO, 0);
    const totalCompras = state.purchases
      .filter((p) => p.proveedor.toLowerCase() === c.nombre.toLowerCase())
      .reduce((acc, p) => acc + p.totalNIO, 0);
    const porPagar = state.payables
      .filter((p) => p.estado !== 'Pagada' && p.proveedor.toLowerCase() === c.nombre.toLowerCase())
      .reduce((acc, p) => acc + p.saldoPendienteNIO, 0);

    return { totalVentas, porCobrar, totalCompras, porPagar };
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          {(['ALL', 'Cliente', 'Proveedor'] as FilterTab[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                tab === t ? 'bg-[#0F172A] text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              {t === 'ALL' ? `Todos (${contacts.length})` : t === 'Cliente' ? 'Clientes' : 'Proveedores'}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0F172A]"
        >
          <Plus className="h-4 w-4" /> Nuevo Cliente / Proveedor
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-3.5">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, teléfono o RUC/cédula..."
            className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-1.5 text-xs focus:border-[#1E3A8A] focus:outline-none"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {filtered.map((c) => {
          const st = getStats(c);
          return (
            <div
              key={c.id}
              className={`flex flex-col justify-between rounded-xl border p-4 ${
                c.activo ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-65'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        c.tipo === 'Cliente'
                          ? 'bg-blue-50 text-[#1E3A8A]'
                          : c.tipo === 'Proveedor'
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {c.tipo}
                    </span>
                    <h4 className="mt-1.5 text-sm font-semibold text-slate-900">{c.nombre}</h4>
                    <p className="text-[11px] font-mono text-slate-400">
                      {c.id} {c.identificacion ? `· ${c.identificacion}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(c)}
                      className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
                      title="Editar"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        applyAction((prev) => deleteContact(prev, c.id), 'Contacto eliminado.')
                      }
                      className="rounded p-1.5 text-rose-400 hover:bg-rose-50 hover:text-rose-700"
                      title="Eliminar"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-3 space-y-1 text-[11px] text-slate-600">
                  {c.telefono && (
                    <p className="flex items-center gap-1.5">
                      <Phone className="h-3 w-3 text-slate-400" /> {c.telefono}
                    </p>
                  )}
                  {c.correo && (
                    <p className="flex items-center gap-1.5">
                      <Mail className="h-3 w-3 text-slate-400" /> {c.correo}
                    </p>
                  )}
                  {c.direccion && (
                    <p className="flex items-center gap-1.5">
                      <MapPin className="h-3 w-3 text-slate-400" /> {c.direccion}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-4 border-t border-slate-100 pt-2.5 grid grid-cols-2 gap-2 text-[11px]">
                {c.tipo !== 'Proveedor' && (
                  <>
                    <div>
                      <span className="text-slate-400 block">Ventas</span>
                      <strong className="text-slate-800">{formatMoney(st.totalVentas, cur, rate)}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Por Cobrar</span>
                      <strong className={st.porCobrar > 0 ? 'text-amber-700' : 'text-slate-700'}>
                        {formatMoney(st.porCobrar, cur, rate)}
                      </strong>
                    </div>
                  </>
                )}
                {c.tipo !== 'Cliente' && (
                  <>
                    <div>
                      <span className="text-slate-400 block">Compras</span>
                      <strong className="text-slate-800">{formatMoney(st.totalCompras, cur, rate)}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Por Pagar</span>
                      <strong className={st.porPagar > 0 ? 'text-rose-700' : 'text-slate-700'}>
                        {formatMoney(st.porPagar, cur, rate)}
                      </strong>
                    </div>
                  </>
                )}
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="col-span-full rounded-xl border border-dashed border-slate-200 bg-white py-12 text-center text-xs text-slate-400">
            No hay clientes o proveedores registrados con esos criterios.
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar Contacto' : 'Nuevo Cliente o Proveedor'}
        subtitle="Podrás seleccionarlo con 1 clic en Ventas (POS), Pedidos y Compras"
      >
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tipo *</label>
              <select
                value={form.tipo}
                onChange={(e) => setForm((f) => ({ ...f, tipo: e.target.value as Contact['tipo'] }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                <option value="Cliente">Cliente</option>
                <option value="Proveedor">Proveedor</option>
                <option value="Ambos">Ambos (Cliente y Proveedor)</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Nombre / Razón Social *</label>
              <input
                required
                value={form.nombre}
                onChange={(e) => setForm((f) => ({ ...f, nombre: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">RUC / Cédula</label>
              <input
                value={form.identificacion}
                onChange={(e) => setForm((f) => ({ ...f, identificacion: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Teléfono</label>
              <input
                value={form.telefono}
                onChange={(e) => setForm((f) => ({ ...f, telefono: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Correo</label>
              <input
                type="email"
                value={form.correo}
                onChange={(e) => setForm((f) => ({ ...f, correo: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Dirección</label>
            <input
              value={form.direccion}
              onChange={(e) => setForm((f) => ({ ...f, direccion: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Notas</label>
            <input
              value={form.notas}
              onChange={(e) => setForm((f) => ({ ...f, notas: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>

          <label className="flex items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              checked={form.activo}
              onChange={(e) => setForm((f) => ({ ...f, activo: e.target.checked }))}
            />
            Contacto activo
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-600"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A8A] px-4 py-2 font-semibold text-white hover:bg-[#0F172A]"
            >
              Guardar Contacto
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
