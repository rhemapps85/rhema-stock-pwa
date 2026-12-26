import React from 'react';
import type { CurrencyCode } from '../../types/domain';
import { formatMoney } from '../../utils/formatters';

interface KpiCardProps {
  title: string;
  amountNIO: number;
  currency: CurrencyCode;
  tasaCambio: number;
  subtitle?: string;
  icon: React.ReactNode;
  tone?: 'default' | 'positive' | 'warning' | 'danger';
}

export const KpiCard: React.FC<KpiCardProps> = ({
  title,
  amountNIO,
  currency,
  tasaCambio,
  subtitle,
  icon,
  tone = 'default',
}) => {
  const secondaryCurrency: CurrencyCode = currency === 'NIO' ? 'USD' : 'NIO';
  const toneBorder =
    tone === 'positive'
      ? 'border-emerald-200/80'
      : tone === 'warning'
        ? 'border-amber-200/80'
        : tone === 'danger'
          ? 'border-rose-200/80'
          : 'border-slate-200';

  const iconBg =
    tone === 'positive'
      ? 'bg-emerald-50 text-emerald-700'
      : tone === 'warning'
        ? 'bg-amber-50 text-amber-700'
        : tone === 'danger'
          ? 'bg-rose-50 text-rose-700'
          : 'bg-slate-100 text-[#1E3A8A]';

  return (
    <div
      className={`rounded-xl border ${toneBorder} bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-slate-300`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500 truncate">
            {title}
          </p>
          <p className="mt-1.5 text-xl font-bold tracking-tight text-slate-900">
            {formatMoney(amountNIO, currency, tasaCambio)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Eq. {formatMoney(amountNIO, secondaryCurrency, tasaCambio)}
          </p>
        </div>
        <div className={`shrink-0 rounded-lg p-2.5 ${iconBg}`}>{icon}</div>
      </div>
      {subtitle && <p className="mt-2.5 border-t border-slate-100 pt-2 text-[11px] text-slate-500">{subtitle}</p>}
    </div>
  );
};
