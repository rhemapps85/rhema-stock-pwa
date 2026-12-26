/**
 * Rhema Stock / Gestor Comercial - Google Apps Script Backend (Zero-Cost REST API)
 * Inicializa las 17 hojas requeridas y provee endpoints GET/POST con LockService.
 */

var SHEET_SCHEMAS = {
  Categorias: ['id', 'nombre', 'prefijoSku', 'descripcion', 'categoriaPadreId', 'color', 'stockMinimoDefault', 'permitirVentaSinStock', 'estado', 'creadoEn'],
  Productos: ['id', 'sku', 'nombre', 'categoriaId', 'subcategoriaId', 'unidad', 'costoUnitarioNIO', 'precioVentaNIO', 'stockActual', 'stockReservado', 'stockMinimo', 'activo', 'creadoEn', 'imagenUrl'],
  Movimientos_Inventario: ['id', 'fecha', 'productoId', 'productoNombre', 'categoriaId', 'tipo', 'cantidad', 'stockAnterior', 'stockNuevo', 'costoUnitarioNIO', 'referenciaTipo', 'referenciaId', 'usuario', 'notas'],
  Compras: ['id', 'numero', 'fecha', 'proveedor', 'metodoPago', 'cuentaId', 'moneda', 'tasaCambio', 'totalNIO', 'totalUSD', 'estadoPago', 'notas', 'usuario'],
  Detalle_Compras: ['id', 'compraId', 'productoId', 'productoNombre', 'categoriaId', 'cantidad', 'costoUnitarioNIO', 'subtotalNIO'],
  Pedidos: ['id', 'numero', 'fecha', 'fechaEntrega', 'cliente', 'telefono', 'estado', 'reservarStock', 'descuentoNIO', 'totalNIO', 'totalUSD', 'tasaCambio', 'ventaIdGenerada', 'lineasJson', 'notas', 'usuario'],
  Ventas: ['id', 'numero', 'fecha', 'cliente', 'metodoPago', 'cuentaId', 'moneda', 'tasaCambio', 'subtotalNIO', 'descuentoNIO', 'totalNIO', 'totalUSD', 'costoTotalNIO', 'estadoPago', 'pedidoOrigenId', 'notas', 'usuario'],
  Detalle_Ventas: ['id', 'ventaId', 'productoId', 'productoNombre', 'categoriaId', 'cantidad', 'costoUnitarioNIO', 'precioUnitarioNIO', 'subtotalNIO'],
  CxC: ['id', 'ventaId', 'ventaNumero', 'cliente', 'fechaEmision', 'fechaVencimiento', 'montoOriginalNIO', 'saldoPendienteNIO', 'tasaCambio', 'estado'],
  CxP: ['id', 'compraId', 'compraNumero', 'proveedor', 'fechaEmision', 'fechaVencimiento', 'montoOriginalNIO', 'saldoPendienteNIO', 'tasaCambio', 'estado'],
  Pagos_CxC: ['id', 'cxcId', 'fecha', 'cuentaId', 'moneda', 'montoOriginal', 'tasaCambio', 'montoNIO', 'montoUSD', 'referencia', 'usuario'],
  Pagos_CxP: ['id', 'cxpId', 'fecha', 'cuentaId', 'moneda', 'montoOriginal', 'tasaCambio', 'montoNIO', 'montoUSD', 'referencia', 'usuario'],
  Gastos_Ingresos: ['id', 'fecha', 'tipo', 'naturaleza', 'rubro', 'descripcion', 'cuentaOrigenId', 'cuentaDestinoId', 'monedaOriginal', 'montoOriginal', 'tasaCambio', 'montoNIO', 'montoUSD', 'diferencialCambiarioNIO', 'comprobante', 'recurrencia', 'referenciaTipo', 'referenciaId', 'usuario'],
  Cuentas_Fondos: ['id', 'nombre', 'tipo', 'moneda', 'saldoActual', 'activo'],
  Cierres_Mensuales: ['id', 'periodo', 'cerradoEn', 'cerradoPor', 'ingresosOperativosNIO', 'ingresosExtraordinariosNIO', 'costoComprasNIO', 'gastosOperativosNIO', 'utilidadNetaNIO', 'bloqueado', 'notas'],
  Config: ['clave', 'valorJson'],
  Auditoria: ['id', 'fecha', 'usuario', 'rol', 'modulo', 'accion', 'entidadId', 'detalle']
};

function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEET_SCHEMAS).forEach(function (sheetName) {
    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
    }
    var headers = SHEET_SCHEMAS[sheetName];
    if (sheet.getLastRow() === 0 || sheet.getLastColumn() < headers.length) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#0F172A').setFontColor('#FFFFFF');
      sheet.setFrozenRows(1);
    }
  });
  return 'Hojas inicializadas correctamente (' + Object.keys(SHEET_SCHEMAS).length + ' hojas).';
}

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || 'PING';
  if (action === 'PING') {
    return jsonResponse({ status: 'ok', message: 'Rhema Stock API activa' });
  }
  if (action === 'GET_STATE') {
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    // Reconstruir Compras con sus lineas
    var compras = readObjects(ss, 'Compras');
    var detCompras = readObjects(ss, 'Detalle_Compras');
    var detComprasMap = {};
    detCompras.forEach(function (l) {
      if (!detComprasMap[l.compraId]) detComprasMap[l.compraId] = [];
      detComprasMap[l.compraId].push(l);
    });
    compras.forEach(function (c) {
      c.lineas = detComprasMap[c.id] || [];
    });

    // Reconstruir Ventas con sus lineas
    var ventas = readObjects(ss, 'Ventas');
    var detVentas = readObjects(ss, 'Detalle_Ventas');
    var detVentasMap = {};
    detVentas.forEach(function (l) {
      if (!detVentasMap[l.ventaId]) detVentasMap[l.ventaId] = [];
      detVentasMap[l.ventaId].push(l);
    });
    ventas.forEach(function (v) {
      v.lineas = detVentasMap[v.id] || [];
    });

    // Reconstruir Pedidos
    var pedidos = readObjects(ss, 'Pedidos');
    pedidos.forEach(function (o) {
      try {
        o.lineas = o.lineasJson ? JSON.parse(o.lineasJson) : [];
      } catch (err) {
        o.lineas = [];
      }
      delete o.lineasJson;
    });

    // Reconstruir Config
    var configRows = readObjects(ss, 'Config');
    var configObj = null;
    configRows.forEach(function (r) {
      if (r.clave === 'business_config' && r.valorJson) {
        try {
          configObj = JSON.parse(r.valorJson);
        } catch (err) {}
      }
    });

    var data = {
      categories: readObjects(ss, 'Categorias'),
      products: readObjects(ss, 'Productos'),
      movements: readObjects(ss, 'Movimientos_Inventario'),
      accounts: readObjects(ss, 'Cuentas_Fondos'),
      purchases: compras,
      orders: pedidos,
      sales: ventas,
      receivables: readObjects(ss, 'CxC'),
      receivablePayments: readObjects(ss, 'Pagos_CxC'),
      payables: readObjects(ss, 'CxP'),
      payablePayments: readObjects(ss, 'Pagos_CxP'),
      cashFlow: readObjects(ss, 'Gastos_Ingresos'),
      monthlyCloses: readObjects(ss, 'Cierres_Mensuales'),
      auditLog: readObjects(ss, 'Auditoria')
    };
    if (configObj) {
      data.config = configObj;
    }

    return jsonResponse({ status: 'ok', data: data });
  }
  return jsonResponse({ error: 'Acción GET no soportada' });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
    var body = JSON.parse(e.postData.contents);
    if (body.action !== 'SYNC_STATE') {
      return jsonResponse({ error: 'Acción POST no soportada' });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    setupSheets();
    var p = body.payload || {};

    writeObjects(ss, 'Categorias', p.categories || []);
    writeObjects(ss, 'Productos', p.products || []);
    writeObjects(ss, 'Movimientos_Inventario', p.movements || []);
    writeObjects(ss, 'Cuentas_Fondos', p.accounts || []);
    writeObjects(ss, 'CxC', p.receivables || []);
    writeObjects(ss, 'Pagos_CxC', p.receivablePayments || []);
    writeObjects(ss, 'CxP', p.payables || []);
    writeObjects(ss, 'Pagos_CxP', p.payablePayments || []);
    writeObjects(ss, 'Gastos_Ingresos', p.cashFlow || []);
    writeObjects(ss, 'Cierres_Mensuales', p.monthlyCloses || []);
    writeObjects(ss, 'Auditoria', p.auditLog || []);

    // Compras + Detalle_Compras
    var compras = p.purchases || [];
    var detalleCompras = [];
    compras.forEach(function (c) {
      (c.lineas || []).forEach(function (l) {
        detalleCompras.push({
          id: l.id,
          compraId: c.id,
          productoId: l.productoId,
          productoNombre: l.productoNombre,
          categoriaId: l.categoriaId,
          cantidad: l.cantidad,
          costoUnitarioNIO: l.costoUnitarioNIO,
          subtotalNIO: l.subtotalNIO
        });
      });
    });
    writeObjects(ss, 'Compras', compras);
    writeObjects(ss, 'Detalle_Compras', detalleCompras);

    // Ventas + Detalle_Ventas
    var ventas = p.sales || [];
    var detalleVentas = [];
    ventas.forEach(function (v) {
      (v.lineas || []).forEach(function (l) {
        detalleVentas.push({
          id: l.id,
          ventaId: v.id,
          productoId: l.productoId,
          productoNombre: l.productoNombre,
          categoriaId: l.categoriaId,
          cantidad: l.cantidad,
          costoUnitarioNIO: l.costoUnitarioNIO,
          precioUnitarioNIO: l.precioUnitarioNIO,
          subtotalNIO: l.subtotalNIO
        });
      });
    });
    writeObjects(ss, 'Ventas', ventas);
    writeObjects(ss, 'Detalle_Ventas', detalleVentas);

    // Pedidos
    var pedidos = (p.orders || []).map(function (o) {
      var copy = Object.assign({}, o);
      copy.lineasJson = JSON.stringify(o.lineas || []);
      return copy;
    });
    writeObjects(ss, 'Pedidos', pedidos);

    // Config
    if (p.config) {
      writeObjects(ss, 'Config', [{ clave: 'business_config', valorJson: JSON.stringify(p.config) }]);
    }

    return jsonResponse({ status: 'ok', syncedAt: new Date().toISOString() });
  } catch (err) {
    return jsonResponse({ error: err.toString() });
  } finally {
    lock.releaseLock();
  }
}

function writeObjects(ss, sheetName, items) {
  var sheet = ss.getSheetByName(sheetName);
  var headers = SHEET_SCHEMAS[sheetName];
  if (!sheet || !headers) return;

  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).clearContent();
  }
  if (!items || items.length === 0) return;

  var rows = items.map(function (item) {
    return headers.map(function (h) {
      var val = item[h];
      return val === undefined || val === null ? '' : val;
    });
  });
  sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
}

function readObjects(ss, sheetName) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() <= 1) return [];
  var headers = SHEET_SCHEMAS[sheetName];
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
  return values.map(function (row) {
    var obj = {};
    headers.forEach(function (h, idx) {
      var val = row[idx];
      if (val instanceof Date) {
        obj[h] = val.toISOString();
      } else {
        obj[h] = val;
      }
    });
    return obj;
  });
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
