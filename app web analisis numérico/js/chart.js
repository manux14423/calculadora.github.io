/**
 * Renderizador de gráfico de distribución (Histograma + Curva Normal) en Canvas 2D puro.
 * No requiere librerías externas; funciona 100% offline.
 */
(function (root) {
  'use strict';

  function normalPdf(x, mean, sd) {
    if (sd <= 0) return 0;
    const z = (x - mean) / sd;
    return Math.exp(-0.5 * z * z) / (sd * Math.sqrt(2 * Math.PI));
  }

  /**
   * Calcula intervalos limpios para el eje horizontal.
   */
  function niceStep(range, targetTicks) {
    if (range <= 0) return 1;
    const rough = range / Math.max(2, targetTicks);
    const pow10 = Math.pow(10, Math.floor(Math.log10(rough)));
    const frac = rough / pow10;
    let niceFrac;
    if (frac <= 1.5) niceFrac = 1;
    else if (frac <= 3) niceFrac = 2;
    else if (frac <= 7) niceFrac = 5;
    else niceFrac = 10;
    return niceFrac * pow10;
  }

  function formatTick(val, step) {
    if (!Number.isFinite(val)) return '';
    const decimals = step < 1 ? Math.min(4, Math.max(1, Math.ceil(-Math.log10(step)) + 1)) : 2;
    return Number(val.toFixed(decimals)).toString();
  }

  /**
   * Dibuja el histograma, curva normal y líneas de especificación (LI, VO, LS, x̄)
   * sobre el canvas proporcionado.
   * @param {HTMLCanvasElement} canvas
   * @param {Object} result Resultado devuelto por CEPStats.calculateSPC
   * @param {{ width?: number, height?: number }} [opts]
   */
  function drawDistributionChart(canvas, result, opts) {
    if (!canvas || !result) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const logicalW = (opts && opts.width) || 840;
    const logicalH = (opts && opts.height) || 440;
    const dpr = (opts && opts.dpr) || (typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1);

    canvas.width = Math.round(logicalW * dpr);
    canvas.height = Math.round(logicalH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const { specs, stats, product } = result;
    const values = result.measurementDetails.map((d) => d.value);
    const { li, vo, ls } = specs;
    const { mean, sd, min, max, n } = stats;

    // Fondo blanco limpio (apto tanto para pantalla como para incrustar en PDF)
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, logicalW, logicalH);

    // Márgenes internos del área de trazado
    const pad = { top: 68, right: 28, bottom: 58, left: 54 };
    const plotW = logicalW - pad.left - pad.right;
    const plotH = logicalH - pad.top - pad.bottom;

    // Título y subtítulo del gráfico
    ctx.fillStyle = '#162235';
    ctx.font = 'bold 14px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`Distribución del Proceso: ${product.name}`, pad.left, 22);

    ctx.fillStyle = '#52627a';
    ctx.font = '12px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
    ctx.fillText(
      `n = ${n}   |   x̄ = ${mean.toFixed(4)} ${product.unit}   |   s = ${sd.toFixed(4)} ${product.unit}   |   LI = ${li}  VO = ${vo}  LS = ${ls}`,
      pad.left,
      40
    );

    // Dominio X
    const span3sMin = sd > 0 ? mean - 3.3 * sd : mean - (ls - li) * 0.25;
    const span3sMax = sd > 0 ? mean + 3.3 * sd : mean + (ls - li) * 0.25;
    const rawMin = Math.min(li, min, span3sMin);
    const rawMax = Math.max(ls, max, span3sMax);
    const baseRange = Math.max(rawMax - rawMin, ls - li, 1e-6);
    const xMin = rawMin - baseRange * 0.07;
    const xMax = rawMax + baseRange * 0.07;

    const toX = (val) => pad.left + ((val - xMin) / (xMax - xMin)) * plotW;

    // Construcción de bins del histograma (regla de Sturges acotada para 10 <= n <= 40)
    const numBins = Math.max(5, Math.min(9, Math.ceil(1 + 3.322 * Math.log10(n))));
    let histMin = min;
    let histMax = max;
    if (histMax === histMin) {
      const halfSpan = Math.max((ls - li) * 0.1, 1e-4);
      histMin -= halfSpan;
      histMax += halfSpan;
    }
    const binWidth = (histMax - histMin) / numBins;
    const bins = Array.from({ length: numBins }, (_, i) => ({
      start: histMin + i * binWidth,
      end: histMin + (i + 1) * binWidth,
      count: 0
    }));

    for (const v of values) {
      let idx = Math.floor((v - histMin) / binWidth);
      if (idx >= numBins) idx = numBins - 1;
      if (idx < 0) idx = 0;
      bins[idx].count += 1;
    }

    const maxBinCount = Math.max(...bins.map((b) => b.count), 1);
    const peakNormalFreq = sd > 0 ? n * binWidth * normalPdf(mean, mean, sd) : 0;
    const yMax = Math.max(maxBinCount, peakNormalFreq) * 1.18;

    const toY = (freq) => pad.top + plotH - (freq / yMax) * plotH;

    // Cuadrícula horizontal
    ctx.strokeStyle = '#e7edf6';
    ctx.lineWidth = 1;
    const yTicks = Math.min(6, Math.max(4, Math.ceil(maxBinCount)));
    ctx.font = '11px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
    ctx.fillStyle = '#52627a';
    ctx.textAlign = 'right';

    for (let i = 0; i <= yTicks; i++) {
      const freqVal = (yMax * i) / yTicks;
      const y = toY(freqVal);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();
      ctx.fillText(freqVal.toFixed(1), pad.left - 8, y + 4);
    }

    // Sombreado sutil de zona de tolerancia [LI, LS]
    const xLi = toX(li);
    const xLs = toX(ls);
    ctx.fillStyle = 'rgba(21, 128, 61, 0.05)';
    ctx.fillRect(xLi, pad.top, Math.max(0, xLs - xLi), plotH);

    // Dibujo de barras del histograma
    for (const bin of bins) {
      const bx1 = toX(bin.start);
      const bx2 = toX(bin.end);
      const barW = Math.max(2, bx2 - bx1 - 2);
      const by = toY(bin.count);
      const barH = pad.top + plotH - by;
      const binCenter = (bin.start + bin.end) / 2;
      const outOfBounds = binCenter < li || binCenter > ls;

      ctx.fillStyle = outOfBounds ? 'rgba(185, 28, 28, 0.45)' : 'rgba(30, 75, 143, 0.45)';
      ctx.strokeStyle = outOfBounds ? '#b91c1c' : '#1e4b8f';
      ctx.lineWidth = 1.2;

      if (bin.count > 0) {
        ctx.fillRect(bx1 + 1, by, barW, barH);
        ctx.strokeRect(bx1 + 1, by, barW, barH);
      }
    }

    // Dibujo de la curva normal ajustada N(mean, sd^2)
    if (sd > 0) {
      ctx.beginPath();
      const samples = 220;
      for (let i = 0; i <= samples; i++) {
        const xv = xMin + ((xMax - xMin) * i) / samples;
        const freq = n * binWidth * normalPdf(xv, mean, sd);
        const px = toX(xv);
        const py = toY(freq);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    // Ejes X e Y
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(pad.left, pad.top);
    ctx.lineTo(pad.left, pad.top + plotH);
    ctx.lineTo(pad.left + plotW, pad.top + plotH);
    ctx.stroke();

    // Ticks del eje X
    const xStep = niceStep(xMax - xMin, 7);
    const firstTick = Math.ceil(xMin / xStep) * xStep;
    ctx.fillStyle = '#52627a';
    ctx.font = '11px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
    ctx.textAlign = 'center';

    for (let tv = firstTick; tv <= xMax; tv += xStep) {
      const px = toX(tv);
      if (px < pad.left + 8 || px > pad.left + plotW - 8) continue;
      ctx.strokeStyle = '#94a3b8';
      ctx.beginPath();
      ctx.moveTo(px, pad.top + plotH);
      ctx.lineTo(px, pad.top + plotH + 5);
      ctx.stroke();
      ctx.fillText(formatTick(tv, xStep), px, pad.top + plotH + 18);
    }

    // Títulos de ejes
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 11.5px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Medición (${product.unit})`, pad.left + plotW / 2, logicalH - 12);

    ctx.save();
    ctx.translate(16, pad.top + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('Frecuencia', 0, 0);
    ctx.restore();

    // Marcadores verticales: LI, VO, LS y media x̄
    const markers = [
      { label: `LI (${li})`, val: li, color: '#dc2626', dash: [6, 4] },
      { label: `VO (${vo})`, val: vo, color: '#0f766e', dash: [4, 4] },
      { label: `LS (${ls})`, val: ls, color: '#dc2626', dash: [6, 4] },
      { label: `x̄ (${Number(mean.toFixed(3))})`, val: mean, color: '#1d4ed8', dash: [] }
    ].sort((a, b) => a.val - b.val);

    // Evitar colisiones horizontales entre etiquetas superiores
    const labelYOffsets = [];
    markers.forEach((m, i) => {
      const px = toX(m.val);
      let row = 0;
      for (let j = 0; j < i; j++) {
        if (Math.abs(px - toX(markers[j].val)) < 78 && labelYOffsets[j] === row) {
          row = (row + 1) % 2;
        }
      }
      labelYOffsets.push(row);

      ctx.save();
      ctx.strokeStyle = m.color;
      ctx.lineWidth = m.dash.length === 0 ? 2.2 : 1.8;
      ctx.setLineDash(m.dash);
      ctx.beginPath();
      ctx.moveTo(px, pad.top);
      ctx.lineTo(px, pad.top + plotH);
      ctx.stroke();
      ctx.restore();

      // Etiqueta tipo pastilla
      ctx.font = 'bold 10.5px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
      const textW = ctx.measureText(m.label).width;
      const boxW = textW + 10;
      const boxH = 18;
      const boxX = Math.max(pad.left, Math.min(pad.left + plotW - boxW, px - boxW / 2));
      const boxY = pad.top - 22 - row * 20;

      ctx.fillStyle = m.color;
      ctx.fillRect(boxX, boxY, boxW, boxH);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(m.label, boxX + boxW / 2, boxY + 12.5);
    });

    // Leyenda compacta en la esquina superior derecha del área
    const legendItems = [
      { label: 'Histograma', color: 'rgba(30, 75, 143, 0.55)', type: 'box' },
      { label: 'Curva normal', color: '#0f172a', type: 'line' },
      { label: 'LI / LS', color: '#dc2626', type: 'dash' },
      { label: 'VO', color: '#0f766e', type: 'dash' },
      { label: 'Media x̄', color: '#1d4ed8', type: 'line' }
    ];

    let lx = pad.left + plotW - 355;
    if (lx < pad.left) lx = pad.left;
    const ly = logicalH - 22;
    ctx.font = '10.5px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
    ctx.textAlign = 'left';

    legendItems.forEach((item) => {
      if (item.type === 'box') {
        ctx.fillStyle = item.color;
        ctx.fillRect(lx, ly - 8, 10, 10);
      } else {
        ctx.save();
        ctx.strokeStyle = item.color;
        ctx.lineWidth = 2;
        if (item.type === 'dash') ctx.setLineDash([4, 2]);
        ctx.beginPath();
        ctx.moveTo(lx, ly - 3);
        ctx.lineTo(lx + 12, ly - 3);
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = '#334155';
      ctx.fillText(item.label, lx + 15, ly);
      lx += ctx.measureText(item.label).width + 26;
    });
  }

  /**
   * Genera una imagen JPEG en DataURL en alta resolución para incrustar en el PDF offline.
   * @param {Object} result
   * @returns {string}
   */
  function renderChartAsJpeg(result) {
    const offscreen = document.createElement('canvas');
    drawDistributionChart(offscreen, result, { width: 920, height: 460, dpr: 1.5 });
    return offscreen.toDataURL('image/jpeg', 0.93);
  }

  root.CEPChart = {
    drawDistributionChart,
    renderChartAsJpeg
  };
})(typeof self !== 'undefined' ? self : this);
