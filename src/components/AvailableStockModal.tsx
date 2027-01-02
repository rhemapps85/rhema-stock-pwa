import React, { useEffect, useMemo, useState } from 'react';
import { Check, ClipboardList, Copy, Printer } from 'lucide-react';
import { Modal } from './ui/Modal';
import type { AppState, Product } from '../types/domain';
import { formatDateTimeNI, formatMoney, formatNumber, getAvailableStock, round2 } from '../utils/formatters';

interface AvailableStockModalProps {
  open: boolean;
  onClose: () => void;
  state: AppState;
  initialCategoryId: string;
}

export const AvailableStockModal: React.FC<AvailableStockModalProps> = ({
  open,
  onClose,
  state,
  initialCategoryId,
}) => {
  const [selectedCatId, setSelectedCatId] = useState<string>(initialCategoryId || 'ALL');
  const [includeQty, setIncludeQty] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    if (open) {
      setSelectedCatId(initialCategoryId || 'ALL');
      setCopied(false);
    }
  }, [open, initialCategoryId]);

  const { monedaBaseReportes: cur, tasaCambio: rate, nombreNegocio } = state.config;

  const categoryMap = useMemo(
    () => new Map(state.categories.map((c) => [c.id, c])),
    [state.categories]
  );

  const availableProducts = useMemo(() => {
    return state.products
      .filter((p) => {
        if (!p.activo) return false;
        if (selectedCatId !== 'ALL' && p.categoriaId !== selectedCatId) return false;
        return getAvailableStock(p) > 0;
      })
      .slice()
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
  }, [state.products, selectedCatId]);

  const groupedByCategory = useMemo(() => {
    const groups = new Map<string, { catName: string; color: string; items: Product[] }>();
    for (const p of availableProducts) {
      const cat = categoryMap.get(p.categoriaId);
      const key = p.categoriaId || 'SIN_CAT';
      const existing = groups.get(key);
      if (existing) {
        existing.items.push(p);
      } else {
        groups.set(key, {
          catName: cat?.nombre || 'Sin categoría',
          color: cat?.color || '#1E3A8A',
          items: [p],
        });
      }
    }
    return Array.from(groups.values()).sort((a, b) =>
      a.catName.localeCompare(b.catName, 'es', { sensitivity: 'base' })
    );
  }, [availableProducts, categoryMap]);

  const totalUnits = useMemo(
    () => round2(availableProducts.reduce((acc, p) => acc + getAvailableStock(p), 0)),
    [availableProducts]
  );

  const activeCategoryName =
    selectedCatId === 'ALL'
      ? 'Todas las categorías'
      : categoryMap.get(selectedCatId)?.nombre || 'Categoría';

  const buildWhatsAppText = () => {
    if (availableProducts.length === 0) return '';
    const lines: string[] = [
      `*${nombreNegocio || 'Catálogo'} — Disponibles (${activeCategoryName})*`,
      '',
    ];

    if (selectedCatId === 'ALL') {
      for (const g of groupedByCategory) {
        lines.push(`*${g.catName}*`);
        for (const p of g.items) {
          const disp = getAvailableStock(p);
          const qtyTxt = includeQty ? ` (${formatNumber(disp)} ${p.unidad})` : '';
          lines.push(`• ${p.nombre}${qtyTxt} — ${formatMoney(p.precioVentaNIO, cur, rate)}`);
        }
        lines.push('');
      }
    } else {
      for (const p of availableProducts) {
        const disp = getAvailableStock(p);
        const qtyTxt = includeQty ? ` (${formatNumber(disp)} ${p.unidad})` : '';
        lines.push(`• ${p.nombre}${qtyTxt} — ${formatMoney(p.precioVentaNIO, cur, rate)}`);
      }
    }

    return lines.join('\n').trim();
  };

  const handleCopy = async () => {
    const text = buildWhatsAppText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback textarea copy
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handlePrint = () => {
    const win = window.open('', '_blank', 'width=800,height=700');
    if (!win) return;
    const esc = (s: string) =>
      s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const rowsHtml = availableProducts
      .map((p) => {
        const cat = categoryMap.get(p.categoriaId)?.nombre || '—';
        const disp = getAvailableStock(p);
        return `
          <tr>
            <td>${esc(p.sku)}</td>
            <td><strong>${esc(p.nombre)}</strong></td>
            <td>${esc(cat)}</td>
            <td style="text-align:right">${formatNumber(disp)} ${esc(p.unidad)}</td>
            <td style="text-align:right"><strong>${esc(formatMoney(p.precioVentaNIO, cur, rate))}</strong></td>
          </tr>`;
      })
      .join('');

    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Productos Disponibles - ${esc(activeCategoryName)}</title>
          <style>
            body { font-family: system-ui, -apple-system, sans-serif; padding: 24px; color: #0f172a; font-size: 12px; }
            h1 { font-size: 18px; margin: 0 0 4px; }
            p { margin: 0 0 14px; color: #475569; }
            table { width: 100%; border-collapse: collapse; margin-top: 10px; }
            th, td { border-bottom: 1px solid #e2e8f0; padding: 8px 6px; text-align: left; }
            th { background: #f8fafc; font-size: 11px; text-transform: uppercase; color: #475569; }
            .summary { margin-top: 14px; font-weight: 600; }
          </style>
        </head>
        <body>
          <h1>${esc(nombreNegocio || 'Rhema Stock')} · Disponibilidad en Stock</h1>
          <p>Categoría: <strong>${esc(activeCategoryName)}</strong> · Generado: ${esc(formatDateTimeNI(new Date().toISOString()))}</p>
          <table>
            <thead>
              <tr>
                <th>SKU</th>
                <th>Producto / Sabor</th>
                <th>Categoría</th>
                <th style="text-align:right">Disponible</th>
                <th style="text-align:right">Precio Venta</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <div class="summary">Total: ${availableProducts.length} producto(s) disponible(s) · ${formatNumber(totalUnits)} unidad(es)</div>
        </body>
      </html>
    `);
    win.document.close();
    win.focus();
    win.print();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Productos Disponibles en Stock"
      subtitle={`Consulta rápida para responder al cliente · ${activeCategoryName}`}
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4 text-xs">
        {/* Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="font-semibold text-slate-700">Categoría:</label>
            <select
              value={selectedCatId}
              onChange={(e) => setSelectedCatId(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-800"
            >
              <option value="ALL">Todas las categorías</option>
              {state.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>
          <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeQty}
              onChange={(e) => setIncludeQty(e.target.checked)}
            />
            <span>Incluir cantidades al copiar</span>
          </label>
        </div>

        {/* Summary */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2">
            <p className="text-[10px] uppercase font-semibold text-emerald-800">
              Productos / Sabores Disponibles
            </p>
            <p className="text-base font-bold text-emerald-900">
              {availableProducts.length} ítem(s)
            </p>
          </div>
          <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2">
            <p className="text-[10px] uppercase font-semibold text-[#1E3A8A]">
              Unidades Disponibles
            </p>
            <p className="text-base font-bold text-[#1E3A8A]">
              {formatNumber(totalUnits)} uds.
            </p>
          </div>
        </div>

        {/* List */}
        {availableProducts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-slate-500">
            <ClipboardList className="mx-auto h-7 w-7 text-slate-400 mb-2" />
            No hay productos con stock disponible en esta categoría.
          </div>
        ) : selectedCatId === 'ALL' ? (
          <div className="space-y-3 max-h-[45vh] overflow-y-auto pr-1">
            {groupedByCategory.map((group) => (
              <div key={group.catName} className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="flex items-center justify-between bg-slate-50 px-3 py-2 border-b border-slate-200">
                  <span className="inline-flex items-center gap-2 font-semibold text-slate-800">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: group.color }}
                    />
                    {group.catName}
                  </span>
                  <span className="text-[11px] text-slate-500">{group.items.length} disponibles</span>
                </div>
                <div className="divide-y divide-slate-100">
                  {group.items.map((p) => {
                    const disp = getAvailableStock(p);
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 bg-white"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 truncate">{p.nombre}</p>
                          <p className="text-[10px] text-slate-400 font-mono">{p.sku}</p>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                            {formatNumber(disp)} {p.unidad}
                          </span>
                          <span className="font-mono font-bold text-[#1E3A8A]">
                            {formatMoney(p.precioVentaNIO, cur, rate)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-[45vh] overflow-y-auto">
            {availableProducts.map((p) => {
              const disp = getAvailableStock(p);
              return (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 px-3 py-2.5 bg-white"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">{p.nombre}</p>
                    <p className="text-[10px] text-slate-400 font-mono">{p.sku}</p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                      {formatNumber(disp)} {p.unidad}
                    </span>
                    <span className="font-mono font-bold text-[#1E3A8A]">
                      {formatMoney(p.precioVentaNIO, cur, rate)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={handlePrint}
            disabled={availableProducts.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <Printer className="h-3.5 w-3.5" /> Imprimir
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            disabled={availableProducts.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? '¡Copiado para WhatsApp!' : 'Copiar para WhatsApp'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#0F172A] px-4 py-2 font-semibold text-white"
          >
            Cerrar
          </button>
        </div>
      </div>
    </Modal>
  );
};
