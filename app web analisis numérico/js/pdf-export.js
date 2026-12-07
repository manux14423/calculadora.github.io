/**
 * Generador nativo de Informes PDF (PDF 1.4) en JavaScript puro.
 * No usa CDN ni librerías externas; funciona 100% offline.
 * Soporta texto en español (WinAnsiEncoding), tablas vectoriales, envoltorio de líneas
 * e incrustación nativa de gráficos JPEG (/DCTDecode).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./stats.js'));
  } else {
    root.CEPPdf = factory(root.CEPStats);
  }
})(typeof self !== 'undefined' ? self : this, function (CEPStats) {
  'use strict';

  // Mapa parcial de caracteres Unicode a bytes WinAnsi (CP1252) para fuentes Type1 Helvetica
  const UNICODE_TO_WINANSI = {
    0x20ac: 0x80, // €
    0x201a: 0x82,
    0x201e: 0x84,
    0x2026: 0x85, // …
    0x2020: 0x86,
    0x2021: 0x87,
    0x2030: 0x89,
    0x2039: 0x8b,
    0x2018: 0x91,
    0x2019: 0x92,
    0x201c: 0x93,
    0x201d: 0x94,
    0x2022: 0x95, // •
    0x2013: 0x96, // –
    0x2014: 0x97, // —
    0x2122: 0x99,
    0x203a: 0x9b
  };

  /**
   * Normaliza símbolos matemáticos no presentes en WinAnsi y convierte la cadena
   * en una secuencia de bytes CP1252 escapada para literales PDF (...).
   */
  function encodePdfText(text) {
    const normalized = String(text == null ? '' : text)
      .replace(/x̄/g, 'x_bar')
      .replace(/X̄/g, 'X_bar')
      .replace(/σ/g, 'sigma')
      .replace(/≥/g, '>=')
      .replace(/≤/g, '<=')
      .replace(/∞/g, 'Infinito')
      .replace(/μ/g, 'u');

    let out = '';
    for (let i = 0; i < normalized.length; i++) {
      const code = normalized.charCodeAt(i);
      let b;
      if (code >= 0x20 && code <= 0x7e) {
        b = code;
      } else if (code >= 0xa0 && code <= 0xff) {
        b = code;
      } else if (UNICODE_TO_WINANSI[code] !== undefined) {
        b = UNICODE_TO_WINANSI[code];
      } else {
        b = 0x3f; // '?'
      }

      if (b === 0x28 || b === 0x29 || b === 0x5c) {
        // Escapar (, ) y \
        out += '\\' + String.fromCharCode(b);
      } else if (b < 0x80) {
        out += String.fromCharCode(b);
      } else {
        // Notación octal PDF segura para bytes >= 0x80
        out += '\\' + b.toString(8).padStart(3, '0');
      }
    }
    return out;
  }

  /**
   * Convierte una cadena ASCII/latina (stream PDF ya escapado) en Uint8Array byte a byte.
   */
  function stringToBytes(str) {
    const bytes = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) {
      bytes[i] = str.charCodeAt(i) & 0xff;
    }
    return bytes;
  }

  /**
   * Decodifica un DataURL JPEG y extrae sus dimensiones reales del marcador SOF.
   */
  function parseJpegDataUrl(dataUrl) {
    if (!dataUrl || typeof dataUrl !== 'string') return null;
    const match = dataUrl.match(/^data:image\/jpe?g;base64,(.+)$/i);
    if (!match) return null;

    const b64 = match[1];
    let bytes;
    if (typeof atob === 'function') {
      const bin = atob(b64);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else if (typeof Buffer !== 'undefined') {
      bytes = new Uint8Array(Buffer.from(b64, 'base64'));
    } else {
      return null;
    }

    // Buscar marcador SOF0 (0xFFC0) o SOF2 (0xFFC2)
    let width = 920;
    let height = 460;
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = bytes[i + 1];
      if (marker === 0xc0 || marker === 0xc2) {
        height = (bytes[i + 5] << 8) | bytes[i + 6];
        width = (bytes[i + 7] << 8) | bytes[i + 8];
        break;
      }
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
      } else {
        const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
        if (segLen < 2) break;
        i += 2 + segLen;
      }
    }

    return { bytes, width, height };
  }

  /**
   * Divide un texto en líneas según un ancho aproximado en caracteres.
   */
  function wrapText(text, maxChars) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return ['—'];
    const words = clean.split(' ');
    const lines = [];
    let current = '';

    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= maxChars) {
        current += ' ' + word;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  function fmt(val, dec = 4) {
    return CEPStats ? CEPStats.formatNum(val, dec) : String(val);
  }

  /**
   * Constructor ligero de páginas PDF con primitivas de dibujo y texto.
   */
  function createPageStream() {
    const ops = [];

    return {
      fillRect(x, y, w, h, r, g, b) {
        ops.push(`q ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f Q`);
      },
      strokeRect(x, y, w, h, r, g, b, lw = 0.7) {
        ops.push(`q ${lw.toFixed(2)} w ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S Q`);
      },
      line(x1, y1, x2, y2, r, g, b, lw = 0.6) {
        ops.push(`q ${lw.toFixed(2)} w ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S Q`);
      },
      text(str, x, y, size = 10, bold = false, r = 0.09, g = 0.13, b = 0.21) {
        const font = bold ? '/F2' : '/F1';
        ops.push(`BT ${font} ${size.toFixed(1)} Tf ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg ${x.toFixed(2)} ${y.toFixed(2)} Td (${encodePdfText(str)}) Tj ET`);
      },
      drawImage(name, x, y, w, h) {
        ops.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /${name} Do Q`);
      },
      build() {
        return ops.join('\n');
      }
    };
  }

  /**
   * Genera el archivo PDF completo como Uint8Array.
   * @param {Object} result Resultado de CEPStats.calculateSPC
   * @param {string|null} chartJpegDataUrl DataURL JPEG del gráfico
   * @returns {Uint8Array}
   */
  function buildPdfBytes(result, chartJpegDataUrl) {
    const PAGE_W = 595.28; // A4 ancho en puntos
    const PAGE_H = 841.89; // A4 alto en puntos
    const MARGIN = 40;
    const CONTENT_W = PAGE_W - MARGIN * 2;

    const jpeg = parseJpegDataUrl(chartJpegDataUrl);
    const { product, specs, stats, indices, conformity, outliers, measurementDetails } = result;
    const dateStr = new Date(result.timestamp || Date.now()).toLocaleString('es-ES');

    // =========================================================================
    // PÁGINA 1: Identificación, Especificaciones, Resultados y Gráfico
    // =========================================================================
    const p1 = createPageStream();

    // Cabecera superior
    p1.fillRect(0, PAGE_H - 64, PAGE_W, 64, 0.075, 0.161, 0.294);
    p1.text('INFORME DE CONTROL ESTADÍSTICO DE PROCESO (CEP)', MARGIN, PAGE_H - 28, 13.5, true, 1, 1, 1);
    p1.text(`Análisis de Capacidad y Conformidad  |  Generado: ${dateStr}`, MARGIN, PAGE_H - 46, 9, false, 0.85, 0.9, 0.98);

    let y = PAGE_H - 84;

    // 1. Identificación del producto o servicio
    p1.text('1. Identificación del Producto o Servicio', MARGIN, y, 11, true, 0.118, 0.294, 0.561);
    y -= 8;
    const descLines = wrapText(product.description || 'Sin descripción adicional.', 82).slice(0, 2);
    const prodBoxH = 44 + descLines.length * 12;
    p1.fillRect(MARGIN, y - prodBoxH, CONTENT_W, prodBoxH, 0.973, 0.98, 0.988);
    p1.strokeRect(MARGIN, y - prodBoxH, CONTENT_W, prodBoxH, 0.82, 0.86, 0.92, 0.7);
    p1.text(`Producto / Servicio: ${product.name}`, MARGIN + 10, y - 16, 9.5, true);
    p1.text(`Unidad de medida: ${product.unit}`, MARGIN + 365, y - 16, 9.5, true);
    p1.text('Descripción:', MARGIN + 10, y - 32, 9, true, 0.32, 0.38, 0.48);
    descLines.forEach((line, idx) => {
      p1.text(line, MARGIN + 72, y - 32 - idx * 12, 9, false);
    });
    y -= prodBoxH + 16;

    // 2. Especificaciones técnicas
    p1.text('2. Especificaciones Técnicas', MARGIN, y, 11, true, 0.118, 0.294, 0.561);
    y -= 8;
    const specBoxH = 38;
    const colW4 = CONTENT_W / 4;
    p1.fillRect(MARGIN, y - specBoxH, CONTENT_W, specBoxH, 0.973, 0.98, 0.988);
    p1.strokeRect(MARGIN, y - specBoxH, CONTENT_W, specBoxH, 0.82, 0.86, 0.92, 0.7);

    const specCols = [
      { label: 'Límite Inferior (LI)', value: `${fmt(specs.li)} ${product.unit}` },
      { label: 'Valor Objetivo (VO)', value: `${fmt(specs.vo)} ${product.unit}` },
      { label: 'Límite Superior (LS)', value: `${fmt(specs.ls)} ${product.unit}` },
      { label: 'Tolerancia (LS - LI)', value: `${fmt(specs.tolerance)} ${product.unit}` }
    ];
    specCols.forEach((c, idx) => {
      const cx = MARGIN + idx * colW4;
      if (idx > 0) p1.line(cx, y, cx, y - specBoxH, 0.85, 0.88, 0.93, 0.6);
      p1.text(c.label, cx + 8, y - 13, 8, false, 0.32, 0.38, 0.48);
      p1.text(c.value, cx + 8, y - 28, 10, true);
    });
    y -= specBoxH + 16;

    // 3. Resultados estadísticos e índices de capacidad
    p1.text('3. Resultados Estadísticos e Índices de Capacidad', MARGIN, y, 11, true, 0.118, 0.294, 0.561);
    y -= 8;

    const kpiRows = [
      [
        { k: 'Tamaño de muestra (n)', v: `${stats.n} mediciones` },
        { k: 'Media muestral (x̄)', v: `${fmt(stats.mean)} ${product.unit}` },
        { k: 'Desv. estándar (s)', v: `${fmt(stats.sd)} ${product.unit}` },
        { k: 'Variabilidad (6σ)', v: `${fmt(stats.sixSigma)} ${product.unit}` }
      ],
      [
        { k: 'Cp (Capacidad potencial)', v: fmt(indices.cp), bold: true },
        { k: 'Cpl (Capacidad inferior)', v: fmt(indices.cpl), bold: true },
        { k: 'Cpu (Capacidad superior)', v: fmt(indices.cpu), bold: true },
        { k: 'Cpm (Índice Taguchi)', v: fmt(indices.cpm), bold: true }
      ],
      [
        { k: 'Cpk = min(Cpl, Cpu)', v: fmt(indices.cpk) },
        { k: 'Mínimo / Máximo', v: `${fmt(stats.min)} / ${fmt(stats.max)}` },
        { k: 'Mediana / IQR', v: `${fmt(stats.median)} / ${fmt(stats.iqr)}` },
        { k: 'Fuera de especificación', v: `${stats.outOfSpecCount} de ${stats.n}` }
      ]
    ];

    const rowH = 34;
    const totalKpiH = rowH * kpiRows.length;
    p1.strokeRect(MARGIN, y - totalKpiH, CONTENT_W, totalKpiH, 0.82, 0.86, 0.92, 0.7);

    kpiRows.forEach((row, rIdx) => {
      const ry = y - rIdx * rowH;
      if (rIdx === 1) {
        p1.fillRect(MARGIN + 0.5, ry - rowH + 0.5, CONTENT_W - 1, rowH - 1, 0.941, 0.965, 1.0);
      }
      if (rIdx > 0) {
        p1.line(MARGIN, ry, MARGIN + CONTENT_W, ry, 0.85, 0.88, 0.93, 0.6);
      }
      row.forEach((cell, cIdx) => {
        const cx = MARGIN + cIdx * colW4;
        if (cIdx > 0) p1.line(cx, ry, cx, ry - rowH, 0.85, 0.88, 0.93, 0.6);
        p1.text(cell.k, cx + 8, ry - 12, 7.8, false, 0.32, 0.38, 0.48);
        p1.text(cell.v, cx + 8, ry - 26, 9.8, true, cell.bold ? 0.118 : 0.09, cell.bold ? 0.294 : 0.13, cell.bold ? 0.561 : 0.21);
      });
    });
    y -= totalKpiH + 16;

    // 4. Gráfico de distribución
    p1.text('4. Gráfico de Distribución (Histograma y Curva Normal)', MARGIN, y, 11, true, 0.118, 0.294, 0.561);
    y -= 8;

    const chartW = CONTENT_W;
    const chartH = jpeg ? Math.min(258, chartW * (jpeg.height / jpeg.width)) : 180;
    p1.strokeRect(MARGIN, y - chartH, chartW, chartH, 0.82, 0.86, 0.92, 0.8);
    if (jpeg) {
      p1.drawImage('Im1', MARGIN + 1, y - chartH + 1, chartW - 2, chartH - 2);
    } else {
      p1.text('Gráfico de distribución disponible en la vista web interactiva.', MARGIN + 16, y - chartH / 2, 10, false, 0.4, 0.45, 0.52);
    }
    y -= chartH + 14;

    // Resumen rápido de conformidad al pie de página 1
    let vBg = [0.925, 0.992, 0.953];
    let vBorder = [0.525, 0.937, 0.675];
    let vColor = [0.082, 0.502, 0.239];
    if (conformity.cssClass === 'aceptable') {
      vBg = [1.0, 0.984, 0.922];
      vBorder = [0.988, 0.827, 0.302];
      vColor = [0.706, 0.325, 0.035];
    } else if (conformity.cssClass === 'no-conforme') {
      vBg = [0.996, 0.949, 0.949];
      vBorder = [0.988, 0.647, 0.647];
      vColor = [0.725, 0.11, 0.11];
    }

    const summaryLines = wrapText(conformity.summary, 88).slice(0, 3);
    const bannerH = 26 + summaryLines.length * 12;
    p1.fillRect(MARGIN, y - bannerH, CONTENT_W, bannerH, vBg[0], vBg[1], vBg[2]);
    p1.strokeRect(MARGIN, y - bannerH, CONTENT_W, bannerH, vBorder[0], vBorder[1], vBorder[2], 0.9);
    p1.text(`Dictamen: ${conformity.status}  (${conformity.cpCategory})`, MARGIN + 10, y - 15, 9.5, true, vColor[0], vColor[1], vColor[2]);
    summaryLines.forEach((line, idx) => {
      p1.text(line, MARGIN + 10, y - 29 - idx * 12, 8.8, false);
    });

    p1.line(MARGIN, 34, PAGE_W - MARGIN, 34, 0.85, 0.88, 0.93, 0.6);
    p1.text(`Control Estadístico de Proceso — ${product.name}`, MARGIN, 22, 8, false, 0.45, 0.5, 0.58);
    p1.text('Página 1 de 2', PAGE_W - MARGIN - 52, 22, 8, false, 0.45, 0.5, 0.58);

    // =========================================================================
    // PÁGINA 2: Conclusión Detallada, Acciones de Mejora y Tabla de Mediciones
    // =========================================================================
    const p2 = createPageStream();

    p2.fillRect(0, PAGE_H - 44, PAGE_W, 44, 0.075, 0.161, 0.294);
    p2.text(`INFORME CEP — ${product.name}`, MARGIN, PAGE_H - 27, 11, true, 1, 1, 1);
    p2.text('Conclusión de Conformidad y Registro de Mediciones', PAGE_W - MARGIN - 230, PAGE_H - 27, 9, false, 0.85, 0.9, 0.98);

    y = PAGE_H - 66;

    // 5. Conclusión de conformidad y acciones de mejora
    p2.text('5. Evaluación de Conformidad y Acciones de Mejora', MARGIN, y, 11, true, 0.118, 0.294, 0.561);
    y -= 8;

    const justLines = wrapText(conformity.justification, 92);
    const actionLines = [];
    conformity.actions.forEach((act, idx) => {
      const wrapped = wrapText(`${idx + 1}. ${act}`, 88);
      wrapped.forEach((wLine, wIdx) => {
        actionLines.push(wIdx === 0 ? wLine : `   ${wLine}`);
      });
    });

    const box5H = 38 + justLines.length * 12 + (actionLines.length > 0 ? 18 + actionLines.length * 11.5 : 0);
    p2.fillRect(MARGIN, y - box5H, CONTENT_W, box5H, vBg[0], vBg[1], vBg[2]);
    p2.strokeRect(MARGIN, y - box5H, CONTENT_W, box5H, vBorder[0], vBorder[1], vBorder[2], 0.8);

    let cy = y - 16;
    p2.text(`Estado: ${conformity.status}  |  ${conformity.cpCategory}`, MARGIN + 10, cy, 10, true, vColor[0], vColor[1], vColor[2]);
    cy -= 15;
    justLines.forEach((line) => {
      p2.text(line, MARGIN + 10, cy, 8.8, false);
      cy -= 12;
    });

    if (actionLines.length > 0) {
      cy -= 4;
      p2.text('Acciones recomendadas:', MARGIN + 10, cy, 9, true, 0.15, 0.2, 0.3);
      cy -= 13;
      actionLines.forEach((line) => {
        p2.text(line, MARGIN + 12, cy, 8.5, false);
        cy -= 11.5;
      });
    }

    y -= box5H + 18;

    // 6. Tabla de mediciones (organizada en 2 bloques paralelos para hasta n=40 en 1 página)
    p2.text(`6. Tabla de Mediciones Registradas (n = ${stats.n}, unidad: ${product.unit})`, MARGIN, y, 11, true, 0.118, 0.294, 0.561);
    y -= 8;

    const half = Math.ceil(measurementDetails.length / 2);
    const leftRows = measurementDetails.slice(0, half);
    const rightRows = measurementDetails.slice(half);
    const gap = 12;
    const tblW = (CONTENT_W - gap) / 2;
    const tHeadH = 18;
    const tRowH = 14.5;
    const rowsCount = leftRows.length;
    const tblH = tHeadH + rowsCount * tRowH;

    function drawMeasurementSubtable(tx, rows) {
      if (rows.length === 0) return;
      const subH = tHeadH + rows.length * tRowH;
      p2.fillRect(tx, y - tHeadH, tblW, tHeadH, 0.91, 0.94, 0.98);
      p2.strokeRect(tx, y - subH, tblW, subH, 0.8, 0.84, 0.9, 0.7);
      p2.line(tx, y - tHeadH, tx + tblW, y - tHeadH, 0.75, 0.8, 0.88, 0.7);

      p2.text('#', tx + 6, y - 12.5, 8, true);
      p2.text(`Valor (${product.unit})`, tx + 32, y - 12.5, 8, true);
      p2.text('Desv. VO', tx + 110, y - 12.5, 8, true);
      p2.text('Estado', tx + 174, y - 12.5, 8, true);

      rows.forEach((item, idx) => {
        const ry = y - tHeadH - idx * tRowH;
        if (idx % 2 === 1) {
          p2.fillRect(tx + 0.5, ry - tRowH + 0.5, tblW - 1, tRowH - 0.5, 0.98, 0.988, 0.996);
        }
        p2.line(tx, ry - tRowH, tx + tblW, ry - tRowH, 0.91, 0.93, 0.96, 0.4);

        const devStr = (item.deviationFromVo >= 0 ? '+' : '') + fmt(item.deviationFromVo, 4);
        let statusStr = 'OK';
        let sr = 0.082;
        let sg = 0.502;
        let sb = 0.239;
        if (item.outOfSpec) {
          statusStr = item.belowLi ? '< LI (Fuera)' : '> LS (Fuera)';
          sr = 0.725;
          sg = 0.11;
          sb = 0.11;
        } else if (item.isOutlier) {
          statusStr = 'OK (Atípico)';
          sr = 0.706;
          sg = 0.325;
          sb = 0.035;
        }

        p2.text(String(item.index), tx + 6, ry - 10.8, 8, false);
        p2.text(fmt(item.value, 4), tx + 32, ry - 10.8, 8, true);
        p2.text(devStr, tx + 110, ry - 10.8, 8, false);
        p2.text(statusStr, tx + 174, ry - 10.8, 7.6, true, sr, sg, sb);
      });
    }

    drawMeasurementSubtable(MARGIN, leftRows);
    if (rightRows.length > 0) {
      drawMeasurementSubtable(MARGIN + tblW + gap, rightRows);
    }

    y -= tblH + 14;

    // Aviso de valores atípicos y referencia de fórmulas
    if (outliers.length > 0 && y > 90) {
      const outStr = outliers
        .map((o) => `#${o.index}: ${fmt(o.value)} (${[o.byIqr ? 'IQR' : '', o.byThreeSigma ? '3*sigma' : ''].filter(Boolean).join('+')})`)
        .join(', ');
      const outLines = wrapText(`Valores atípicos detectados (IQR / media ± 3*s): ${outStr}`, 92).slice(0, 3);
      const outH = 12 + outLines.length * 11;
      p2.fillRect(MARGIN, y - outH, CONTENT_W, outH, 1.0, 0.984, 0.922);
      p2.strokeRect(MARGIN, y - outH, CONTENT_W, outH, 0.988, 0.827, 0.302, 0.7);
      outLines.forEach((line, i) => {
        p2.text(line, MARGIN + 8, y - 13 - i * 11, 8, i === 0, 0.47, 0.21, 0.06);
      });
      y -= outH + 10;
    }

    if (y > 68) {
      p2.text(
        'Fórmulas: Cp = (LS-LI)/(6s) | Cpl = (x_bar-LI)/(3s) | Cpu = (LS-x_bar)/(3s) | Cpm = (LS-LI)/(6*sqrt(s^2+(x_bar-VO)^2))',
        MARGIN,
        50,
        7.5,
        false,
        0.42,
        0.48,
        0.56
      );
    }

    p2.line(MARGIN, 34, PAGE_W - MARGIN, 34, 0.85, 0.88, 0.93, 0.6);
    p2.text('Criterio de referencia: Cp >= 1.33 Capaz | 1.00 <= Cp < 1.33 Aceptable | Cp < 1.00 No capaz', MARGIN, 22, 8, false, 0.45, 0.5, 0.58);
    p2.text('Página 2 de 2', PAGE_W - MARGIN - 52, 22, 8, false, 0.45, 0.5, 0.58);

    // =========================================================================
    // Ensamblaje binario del documento PDF 1.4
    // =========================================================================
    const objects = [];
    // Helper para agregar objetos indexados desde 1
    function addObj(bodyBytes) {
      objects.push(bodyBytes);
      return objects.length;
    }

    const s1Bytes = stringToBytes(p1.build());
    const s2Bytes = stringToBytes(p2.build());

    // 1: Catalog
    const catalogId = addObj(stringToBytes('<< /Type /Catalog /Pages 2 0 R >>'));
    // 2: Pages (placeholder, se actualiza luego)
    const pagesId = addObj(new Uint8Array(0));
    // 3: Font F1 Helvetica
    const f1Id = addObj(stringToBytes('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'));
    // 4: Font F2 Helvetica-Bold
    const f2Id = addObj(stringToBytes('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'));

    // 5: Image XObject (opcional)
    let imId = null;
    if (jpeg) {
      const head = stringToBytes(
        `<< /Type /XObject /Subtype /Image /Width ${jpeg.width} /Height ${jpeg.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.bytes.length} >>\nstream\n`
      );
      const tail = stringToBytes('\nendstream');
      const combined = new Uint8Array(head.length + jpeg.bytes.length + tail.length);
      combined.set(head, 0);
      combined.set(jpeg.bytes, head.length);
      combined.set(tail, head.length + jpeg.bytes.length);
      imId = addObj(combined);
    }

    // Content streams
    function makeStreamObj(streamBytes) {
      const h = stringToBytes(`<< /Length ${streamBytes.length} >>\nstream\n`);
      const t = stringToBytes('\nendstream');
      const full = new Uint8Array(h.length + streamBytes.length + t.length);
      full.set(h, 0);
      full.set(streamBytes, h.length);
      full.set(t, h.length + streamBytes.length);
      return addObj(full);
    }

    const c1Id = makeStreamObj(s1Bytes);
    const c2Id = makeStreamObj(s2Bytes);

    const xObjRes = imId ? `/XObject << /Im1 ${imId} 0 R >>` : '';
    const page1Id = addObj(
      stringToBytes(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R >> ${xObjRes} >> /Contents ${c1Id} 0 R >>`
      )
    );
    const page2Id = addObj(
      stringToBytes(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R >> >> /Contents ${c2Id} 0 R >>`
      )
    );

    // Actualizar objeto Pages (#2)
    objects[pagesId - 1] = stringToBytes(`<< /Type /Pages /Kids [${page1Id} 0 R ${page2Id} 0 R] /Count 2 >>`);

    // Escribir cabecera, objetos, xref y trailer calculando offsets exactos en bytes
    const chunks = [];
    let byteLen = 0;

    function pushBytes(arr) {
      chunks.push(arr);
      byteLen += arr.length;
    }

    // Cabecera PDF 1.4 con bytes binarios de comentario
    pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    const offsets = [0];
    objects.forEach((objBytes, idx) => {
      offsets.push(byteLen);
      pushBytes(stringToBytes(`${idx + 1} 0 obj\n`));
      pushBytes(objBytes);
      pushBytes(stringToBytes('\nendobj\n'));
    });

    const xrefOffset = byteLen;
    let xrefStr = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      xrefStr += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    xrefStr += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    pushBytes(stringToBytes(xrefStr));

    const finalPdf = new Uint8Array(byteLen);
    let cursor = 0;
    for (const chunk of chunks) {
      finalPdf.set(chunk, cursor);
      cursor += chunk.length;
    }
    return finalPdf;
  }

  /**
   * Genera y dispara la descarga del Informe PDF en el navegador.
   */
  function downloadReport(result, chartJpegDataUrl) {
    const pdfBytes = buildPdfBytes(result, chartJpegDataUrl);
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);

    const safeName = String(result.product.name || 'proceso')
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);

    const a = document.createElement('a');
    a.href = url;
    a.download = `informe-cep-${safeName || 'capacidad'}.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  return {
    buildPdfBytes,
    downloadReport
  };
});
