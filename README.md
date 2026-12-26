# Rhema Stock | Gestor Comercial PWA

Aplicación Web Progresiva (PWA) responsiva y multiplataforma (Android, iOS, Windows) para gestión integral de inventarios, compras, pedidos, ventas (POS), caja, cuentas por cobrar, cuentas por pagar y analítica de negocio, con soporte bimoneda (`C$ NIO` / `$ USD`) y sincronización gratuita con Google Sheets.

## Estructura de Carpetas

```text
rhema-stock/
├── apps-script/
│   └── Code.gs                 # Backend REST gratuito para Google Sheets (17 hojas + LockService)
├── public/
│   ├── icons/
│   │   ├── icon-192.svg        # Ícono PWA 192x192
│   │   └── icon-512.svg        # Ícono PWA 512x512
│   ├── manifest.json           # Manifiesto PWA instalable
│   └── sw.js                   # Service Worker offline-first
├── src/
│   ├── components/ui/          # Modal y KpiCard ejecutivos
│   ├── data/demoPreset.ts      # Preset inicial "Negocio de Paletas" y comercio en blanco
│   ├── modules/                # Los 9 módulos interconectados
│   ├── services/sheetsSync.ts  # Cliente REST hacia Google Apps Script
│   ├── store/
│   │   ├── engine.ts           # Lógica pura de negocio y validaciones estrictas
│   │   └── useAppStore.ts      # Persistencia LocalStorage + cola offline
│   ├── types/domain.ts         # Modelo de datos TypeScript
│   └── utils/
│       ├── analytics.ts        # Cálculos consolidados sin doble conteo
│       ├── formatters.ts       # Fechas DD/MM/YYYY, bimoneda C$/$, estados de stock
│       └── calculations.test.ts# Pruebas unitarias (Vitest)
└── package.json
```

## Despliegue Gratuito

### 1. Backend en Google Sheets (Opcional — funciona 100% offline con LocalStorage)
1. Crea una hoja de cálculo nueva en [Google Sheets](https://sheets.google.com).
2. Ve a **Extensiones → Apps Script**.
3. Pega el contenido de `apps-script/Code.gs` y guarda.
4. Ejecuta la función `setupSheets()` una vez para crear automáticamente las 17 hojas (`Categorias`, `Productos`, `Movimientos_Inventario`, `Compras`, `Detalle_Compras`, `Pedidos`, `Ventas`, `Detalle_Ventas`, `CxC`, `CxP`, `Pagos_CxC`, `Pagos_CxP`, `Gastos_Ingresos`, `Cuentas_Fondos`, `Cierres_Mensuales`, `Config`, `Auditoria`).
5. Haz clic en **Implementar → Nueva implementación → Aplicación web**:
   - **Ejecutar como:** Yo
   - **Quién tiene acceso:** Cualquier usuario
6. Copia la URL `/exec` y pégala en **Configuración y Auditoría → Backend Gratuito (Google Sheets)** dentro de la app.

### 2. Frontend PWA (Vercel / Netlify / GitHub Pages)
- **Vercel / Netlify:** Conecta tu repositorio, usa comando de build `npm run build` y directorio de salida `dist`.
- **GitHub Pages:** Ejecuta `npm run build` y publica el contenido de `dist/` en la rama `gh-pages`.

## Scripts Locales

```bash
npm install
npm run dev      # Servidor de desarrollo
npm test         # Pruebas unitarias de cálculos y validaciones
npm run build    # Build de producción
```
