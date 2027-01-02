import { useEffect, useState } from 'react';
import {
  BookOpen,
  Boxes,
  ClipboardList,
  Cloud,
  CreditCard,
  Download,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Receipt,
  RefreshCw,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Sliders,
  Sun,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { Modal } from './components/ui/Modal';
import { AccountingModule } from './modules/AccountingModule';
import { CashFlowModule } from './modules/CashFlowModule';
import { ContactsModule } from './modules/ContactsModule';
import { DashboardModule } from './modules/DashboardModule';
import { InventoryModule } from './modules/InventoryModule';
import { OrdersModule } from './modules/OrdersModule';
import { ParametrizationModule } from './modules/ParametrizationModule';
import { PurchasesModule } from './modules/PurchasesModule';
import { ReceivablesPayablesModule } from './modules/ReceivablesPayablesModule';
import { SalesHistoryModule } from './modules/SalesHistoryModule';
import { SalesPosModule } from './modules/SalesPosModule';
import { SettingsAuditModule } from './modules/SettingsAuditModule';
import { useAppStore } from './store/useAppStore';
import type { Purchase, Sale } from './types/domain';
import {
  confirmExitApp,
  initRootBackGuard,
  pushBackLayer,
  setExitConfirmVisible,
} from './utils/backNavigation';
import {
  applyFontScale,
  FONT_SCALE_OPTIONS,
  loadFontScale,
  type FontScale,
} from './utils/fontScale';
import { applyTheme, loadTheme, type ThemeMode } from './utils/theme';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard y Analítica', icon: LayoutDashboard },
  { id: 'pos', label: 'Ventas (POS)', icon: ShoppingCart },
  { id: 'sales-history', label: 'Historial de Ventas', icon: History },
  { id: 'inventory', label: 'Catálogo e Inventario', icon: Boxes },
  { id: 'purchases', label: 'Compras', icon: ShoppingBag },
  { id: 'orders', label: 'Pedidos / Preventas', icon: ClipboardList },
  { id: 'contacts', label: 'Clientes y Proveedores', icon: Users },
  { id: 'cashflow', label: 'Caja, Gastos e Ingresos', icon: Wallet },
  { id: 'cxc', label: 'Cuentas por Cobrar', icon: CreditCard },
  { id: 'cxp', label: 'Cuentas por Pagar', icon: Receipt },
  { id: 'accounting', label: 'Contabilidad', icon: BookOpen },
  { id: 'parametrization', label: 'Parametrización', icon: Sliders },
  { id: 'settings', label: 'Configuración y Auditoría', icon: Settings },
];

export function App() {
  const {
    state,
    isOnline,
    syncing,
    firebaseUser,
    loginWithGoogle,
    logoutGoogle,
    toast,
    applyAction,
    updateConfig,
    loadPaletasDemo,
    startBlankBusiness,
    syncNow,
    importFullState,
  } = useAppStore();

  const [activeTab, setActiveTab] = useState(() => {
    try {
      const saved = localStorage.getItem('rhema_active_tab_v1');
      if (saved && NAV_ITEMS.some((n) => n.id === saved)) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'dashboard';
  });
  const [saleToEdit, setSaleToEdit] = useState<Sale | null>(null);
  const [purchaseToEdit, setPurchaseToEdit] = useState<Purchase | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [fontScale, setFontScale] = useState<FontScale>(() => loadFontScale());
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());

  useEffect(() => {
    return initRootBackGuard(
      () => setExitConfirmOpen(true),
      () => setExitConfirmOpen(false)
    );
  }, []);

  useEffect(() => {
    setExitConfirmVisible(exitConfirmOpen);
  }, [exitConfirmOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    return pushBackLayer(() => setMobileMenuOpen(false));
  }, [mobileMenuOpen]);

  useEffect(() => {
    try {
      localStorage.setItem('rhema_active_tab_v1', activeTab);
    } catch {
      // ignore storage errors
    }
  }, [activeTab]);

  useEffect(() => {
    applyFontScale(fontScale);
  }, [fontScale]);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0F172A] text-slate-200 border-r border-slate-800">
        <div className="flex items-center gap-3 px-5 py-5 border-b border-slate-800">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1E3A8A] text-white font-bold text-sm shadow-inner">
            RS
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-white truncate">Rhema Stock</p>
            <p className="text-[11px] text-slate-400 truncate">{state.config.nombreNegocio}</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#1E3A8A] text-white'
                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 p-4 text-[11px] text-slate-400 space-y-1">
          <div className="flex items-center justify-between">
            <span>Preset:</span>
            <span className="text-slate-200 font-medium">{state.config.presetActivo}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Rol:</span>
            <span className="text-slate-200 font-medium">{state.config.rolActual}</span>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-72 flex-col bg-[#0F172A] text-slate-200">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
              <span className="text-sm font-bold text-white">Rhema Stock</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 px-3 py-4 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-xs font-medium ${
                      active ? 'bg-[#1E3A8A] text-white' : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/95 backdrop-blur px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 lg:hidden"
              aria-label="Menú"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-bold text-slate-900 truncate">{activeNav.label}</h1>
              <p className="text-[11px] text-slate-500 truncate">
                {state.config.nombreNegocio} · Tasa: C$ {state.config.tasaCambio.toFixed(2)} / $1
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Theme Switcher */}
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              title={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
              aria-label={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Claro</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-[#1E3A8A]" />
                  <span className="hidden sm:inline">Oscuro</span>
                </>
              )}
            </button>

            {/* Font Size Switcher (Accessibility) */}
            <div
              className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold"
              role="group"
              aria-label="Tamaño de letra"
              title="Ajustar tamaño de letra para mayor legibilidad"
            >
              {FONT_SCALE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setFontScale(opt.value)}
                  title={opt.label}
                  aria-label={`Tamaño de letra ${opt.label}`}
                  className={`rounded-md px-2 py-1 transition-colors ${
                    fontScale === opt.value
                      ? 'bg-[#1E3A8A] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              ))}
            </div>

            {/* Currency Switcher */}
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => updateConfig({ monedaBaseReportes: 'NIO' })}
                className={`rounded-md px-2.5 py-1 transition-colors ${
                  state.config.monedaBaseReportes === 'NIO'
                    ? 'bg-[#0F172A] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                C$ NIO
              </button>
              <button
                type="button"
                onClick={() => updateConfig({ monedaBaseReportes: 'USD' })}
                className={`rounded-md px-2.5 py-1 transition-colors ${
                  state.config.monedaBaseReportes === 'USD'
                    ? 'bg-[#0F172A] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                $ USD
              </button>
            </div>

            {/* Firebase Realtime Cloud Auth */}
            {firebaseUser ? (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-medium text-[#1E3A8A]">
                <Cloud className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden md:inline max-w-[140px] truncate">
                  {firebaseUser.email || 'Tiempo Real'}
                </span>
                <button
                  type="button"
                  onClick={() => void logoutGoogle()}
                  className="ml-1 rounded p-0.5 text-slate-500 hover:bg-blue-100 hover:text-slate-900"
                  title="Cerrar sesión de nube"
                >
                  <LogOut className="h-3 w-3" />
                </button>
              </div>
            ) : typeof window !== 'undefined' && window.self !== window.top ? (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0F172A]"
              >
                <Cloud className="h-3.5 w-3.5" /> Abrir en Navegador para Nube
              </a>
            ) : (
              <button
                type="button"
                onClick={() => void loginWithGoogle()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0F172A]"
                title="Inicia sesión con Google para sincronizar en tiempo real entre dispositivos"
              >
                <Cloud className="h-3.5 w-3.5" />
                <span>Tiempo Real (Google)</span>
              </button>
            )}

            {/* Online / Sync status */}
            <button
              type="button"
              onClick={() => void syncNow()}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium ${
                isOnline
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
              title="Clic para sincronizar cambios pendientes con Firestore"
            >
              {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{isOnline ? 'En línea' : 'Offline'}</span>
              {state.syncQueue.length > 0 && (
                <span className="rounded-full bg-amber-600 px-1.5 text-[10px] text-white">
                  {state.syncQueue.length}
                </span>
              )}
              {syncing && <RefreshCw className="h-3 w-3 animate-spin" />}
            </button>

            {installPrompt && (
              <button
                type="button"
                onClick={() => void handleInstallPwa()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0F172A]"
              >
                <Download className="h-3.5 w-3.5" /> Instalar App
              </button>
            )}
          </div>
        </header>

        {/* Toast Notification */}
        {toast && (
          <div className="fixed bottom-4 right-4 z-50 max-w-sm">
            <div
              className={`rounded-xl border px-4 py-3 text-xs font-medium shadow-lg ${
                toast.type === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-900'
                  : toast.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-blue-200 bg-blue-50 text-blue-900'
              }`}
            >
              {toast.message}
            </div>
          </div>
        )}

        {/* Active Module */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardModule state={state} onNavigate={(tab) => setActiveTab(tab)} />
          )}
          {activeTab === 'pos' && (
            <SalesPosModule
              state={state}
              applyAction={applyAction}
              saleToEdit={saleToEdit}
              onClearSaleToEdit={() => setSaleToEdit(null)}
            />
          )}
          {activeTab === 'sales-history' && (
            <SalesHistoryModule
              state={state}
              applyAction={applyAction}
              onNewSale={() => {
                setSaleToEdit(null);
                setActiveTab('pos');
              }}
              onEditSale={(s) => {
                setSaleToEdit(s);
                setActiveTab('pos');
              }}
            />
          )}
          {activeTab === 'inventory' && <InventoryModule state={state} applyAction={applyAction} />}
          {activeTab === 'purchases' && (
            <PurchasesModule
              state={state}
              applyAction={applyAction}
              purchaseToEdit={purchaseToEdit}
              onClearPurchaseToEdit={() => setPurchaseToEdit(null)}
            />
          )}
          {activeTab === 'orders' && <OrdersModule state={state} applyAction={applyAction} />}
          {activeTab === 'contacts' && <ContactsModule state={state} applyAction={applyAction} />}
          {activeTab === 'cashflow' && (
            <CashFlowModule
              state={state}
              applyAction={applyAction}
              onEditSale={(s) => {
                setSaleToEdit(s);
                setActiveTab('pos');
              }}
              onEditPurchase={(p) => {
                setPurchaseToEdit(p);
                setActiveTab('purchases');
              }}
            />
          )}
          {activeTab === 'cxc' && (
            <ReceivablesPayablesModule mode="cxc" state={state} applyAction={applyAction} />
          )}
          {activeTab === 'cxp' && (
            <ReceivablesPayablesModule mode="cxp" state={state} applyAction={applyAction} />
          )}
          {activeTab === 'accounting' && (
            <AccountingModule state={state} applyAction={applyAction} />
          )}
          {activeTab === 'parametrization' && (
            <ParametrizationModule
              state={state}
              applyAction={applyAction}
              updateConfig={updateConfig}
            />
          )}
          {activeTab === 'settings' && (
            <SettingsAuditModule
              state={state}
              fontScale={fontScale}
              onFontScaleChange={setFontScale}
              theme={theme}
              onThemeChange={setTheme}
              loadPaletasDemo={loadPaletasDemo}
              startBlankBusiness={startBlankBusiness}
              importFullState={importFullState}
            />
          )}
        </main>
      </div>

      {/* Exit Confirmation Modal on Back Gesture */}
      <Modal
        open={exitConfirmOpen}
        onClose={() => setExitConfirmOpen(false)}
        title="¿Deseas salir de la aplicación?"
        subtitle="Confirma si quieres cerrar o salir de Rhema Stock & Finanzas"
        maxWidth="max-w-sm"
        disableBackLayer
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-600">
            Si presionaste hacia atrás por accidente, puedes permanecer en tu pantalla actual sin
            perder tu trabajo.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setExitConfirmOpen(false)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              Quedarse
            </button>
            <button
              type="button"
              onClick={() => {
                setExitConfirmOpen(false);
                confirmExitApp();
              }}
              className="rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-700"
            >
              Salir
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default App;
