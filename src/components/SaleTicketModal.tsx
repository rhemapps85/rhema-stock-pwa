import React, { useState } from 'react';
import { Check, Copy, Printer } from 'lucide-react';
import { Modal } from './ui/Modal';
import type { AccountFund, Sale } from '../types/domain';
import { formatDateTimeNI } from '../utils/formatters';

interface Props {
  sale: Sale | null;
  businessName: string;
  accounts: AccountFund[];
  onClose: () => void;
}

export const SaleTicketModal: React.FC<Props> = ({
  sale,
  businessName,
  accounts,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  if (!sale) return null;

  const accountName = sale.cuentaId
    ? accounts.find((a) => a.id === sale.cuentaId)?.nombre || 'Caja'
    : 'Crédito (CxC)';

  const handleCopyText = async () => {
    const linesText = sale.lineas
      .map(
        (l) =>
          `${l.cantidad}x ${l.productoNombre} — C$ ${l.subtotalNIO.toFixed(2)}`
      )
      .join('\n');

    const parts = [
      `*${businessName}*`,
      `Ticket: ${sale.numero}`,
      `Fecha: ${formatDateTimeNI(sale.fecha)}`,
      `Cliente: ${sale.cliente}`,
      `Pago: ${sale.metodoPago} (${accountName})`,
      '-------------------------',
      linesText,
      '-------------------------',
      `Subtotal: C$ ${sale.subtotalNIO.toFixed(2)}`,
    ];
    if (sale.descuentoNIO > 0) {
      parts.push(`Descuento: -C$ ${sale.descuentoNIO.toFixed(2)}`);
    }
    if (sale.deliveryNIO && sale.deliveryNIO > 0) {
      parts.push(`Delivery: +C$ ${sale.deliveryNIO.toFixed(2)}`);
    }
    if (sale.deliveryDireccion) {
      parts.push(`Dirección: ${sale.deliveryDireccion}`);
    }
    parts.push(`*TOTAL: C$ ${sale.totalNIO.toFixed(2)} ($ ${sale.totalUSD.toFixed(2)})*`);
    parts.push('¡Gracias por su compra!');

    try {
      await navigator.clipboard.writeText(parts.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <Modal
      open={Boolean(sale)}
      onClose={onClose}
      title={`Ticket de Venta ${sale.numero}`}
      subtitle="Comprobante listo para imprimir o compartir"
      maxWidth="max-w-md"
    >
      <div className="space-y-4">
        <div
          id="printable-ticket"
          className="mx-auto max-w-[340px] rounded-lg border border-dashed border-slate-300 bg-white p-4 font-mono text-[11px] text-slate-900"
        >
          <div className="text-center border-b border-dashed border-slate-300 pb-2.5 space-y-0.5">
            <p className="text-sm font-bold uppercase tracking-wide">{businessName}</p>
            <p className="text-[10px] text-slate-500">COMPROBANTE DE VENTA</p>
            <p className="font-bold text-slate-800">{sale.numero}</p>
            <p className="text-[10px] text-slate-600">{formatDateTimeNI(sale.fecha)}</p>
          </div>

          <div className="border-b border-dashed border-slate-300 py-2 space-y-0.5 text-[11px]">
            <p>
              <span className="text-slate-500">Cliente:</span>{' '}
              <span className="font-semibold">{sale.cliente}</span>
            </p>
            <p>
              <span className="text-slate-500">Atendió:</span> {sale.usuario}
            </p>
            <p>
              <span className="text-slate-500">Pago:</span> {sale.metodoPago} ({accountName})
            </p>
            {sale.moneda === 'USD' && (
              <p>
                <span className="text-slate-500">Moneda:</span> USD · T.C. C${' '}
                {sale.tasaCambio.toFixed(4)}
              </p>
            )}
            {sale.deliveryDireccion && (
              <p>
                <span className="text-slate-500">Entrega:</span> {sale.deliveryDireccion}
              </p>
            )}
          </div>

          <div className="border-b border-dashed border-slate-300 py-2 space-y-1.5">
            <div className="flex justify-between text-[10px] font-bold uppercase text-slate-500">
              <span>Cant / Descripción</span>
              <span>Importe</span>
            </div>
            {sale.lineas.map((l) => (
              <div key={l.id} className="flex justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium truncate">
                    {l.cantidad}x {l.productoNombre}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    @ C$ {l.precioUnitarioNIO.toFixed(2)}
                  </p>
                </div>
                <span className="font-semibold shrink-0">C$ {l.subtotalNIO.toFixed(2)}</span>
              </div>
            ))}
          </div>

          <div className="pt-2 space-y-1">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal:</span>
              <span>C$ {sale.subtotalNIO.toFixed(2)}</span>
            </div>
            {sale.descuentoNIO > 0 && (
              <div className="flex justify-between text-rose-600">
                <span>Descuento:</span>
                <span>-C$ {sale.descuentoNIO.toFixed(2)}</span>
              </div>
            )}
            {sale.deliveryNIO && sale.deliveryNIO > 0 ? (
              <div className="flex justify-between text-slate-700">
                <span>Delivery:</span>
                <span>+C$ {sale.deliveryNIO.toFixed(2)}</span>
              </div>
            ) : null}
            <div className="flex justify-between border-t border-slate-300 pt-1.5 text-xs font-bold">
              <span>TOTAL:</span>
              <span>C$ {sale.totalNIO.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-[10px] text-slate-500">
              <span>Equivalente USD:</span>
              <span>$ {sale.totalUSD.toFixed(2)}</span>
            </div>
          </div>

          <p className="mt-3 border-t border-dashed border-slate-300 pt-2 text-center text-[10px] text-slate-500">
            ¡Gracias por su compra!
          </p>
        </div>

        <div className="no-print flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={() => void handleCopyText()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copiado' : 'Copiar texto'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0F172A]"
          >
            <Printer className="h-3.5 w-3.5" /> Imprimir / PDF
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Cerrar
          </button>
        </div>
      </div>
    </Modal>
  );
};
