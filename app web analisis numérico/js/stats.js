/**
 * Motor estadístico, validaciones y evaluación de capacidad/conformidad (CEP).
 * Compatible con navegador (window.CEPStats) y Node.js (module.exports).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CEPStats = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MIN_MEASUREMENTS = 10;
  const MAX_MEASUREMENTS = 40;
  const STRICT_NUMBER_REGEX = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;

  /**
   * Parsea un texto libre con valores separados por comas, espacios,
   * punto y coma o saltos de línea.
   * @param {string} rawText
   * @returns {{ values: number[], invalidTokens: string[] }}
   */
  function parseMeasurementsText(rawText) {
    const trimmed = String(rawText || '').trim();
    if (!trimmed) {
      return { values: [], invalidTokens: [] };
    }

    const tokens = trimmed.split(/[\s,;]+/).filter(Boolean);
    const values = [];
    const invalidTokens = [];

    for (const token of tokens) {
      if (!STRICT_NUMBER_REGEX.test(token)) {
        invalidTokens.push(token);
        continue;
      }
      const num = Number(token);
      if (!Number.isFinite(num)) {
        invalidTokens.push(token);
      } else {
        values.push(num);
      }
    }

    return { values, invalidTokens };
  }

  /**
   * Valida una lista de valores provenientes de campos individuales.
   * @param {string[]} rawFields
   * @returns {{ values: number[], emptyIndices: number[], invalidIndices: number[] }}
   */
  function parseMeasurementFields(rawFields) {
    const values = [];
    const emptyIndices = [];
    const invalidIndices = [];

    rawFields.forEach((raw, idx) => {
      const s = String(raw == null ? '' : raw).trim();
      if (s === '') {
        emptyIndices.push(idx + 1);
      } else if (!STRICT_NUMBER_REGEX.test(s) || !Number.isFinite(Number(s))) {
        invalidIndices.push(idx + 1);
      } else {
        values.push(Number(s));
      }
    });

    return { values, emptyIndices, invalidIndices };
  }

  /**
   * Valida todos los parámetros de entrada según las reglas del sistema.
   * @param {Object} input
   * @returns {{ valid: boolean, errors: string[], parsed: Object|null }}
   */
  function validateInputs(input) {
    const errors = [];
    const productName = String(input.productName || '').trim();
    const productDesc = String(input.productDesc || '').trim();
    const productUnit = String(input.productUnit || '').trim();

    if (!productName) {
      errors.push('Ingrese el nombre del producto o servicio.');
    }
    if (!productUnit) {
      errors.push('Ingrese la unidad de medida (por ejemplo, mm).');
    }

    const liRaw = String(input.li == null ? '' : input.li).trim();
    const voRaw = String(input.vo == null ? '' : input.vo).trim();
    const lsRaw = String(input.ls == null ? '' : input.ls).trim();

    const li = STRICT_NUMBER_REGEX.test(liRaw) ? Number(liRaw) : NaN;
    const vo = STRICT_NUMBER_REGEX.test(voRaw) ? Number(voRaw) : NaN;
    const ls = STRICT_NUMBER_REGEX.test(lsRaw) ? Number(lsRaw) : NaN;

    if (!Number.isFinite(li) || !Number.isFinite(vo) || !Number.isFinite(ls)) {
      errors.push('Las especificaciones LI, VO y LS deben ser valores numéricos válidos y no estar vacíos.');
    } else if (!(li < vo && vo < ls)) {
      errors.push('Las especificaciones deben cumplir estrictamente la relación LI < VO < LS.');
    }

    const emptyIndices = Array.isArray(input.emptyIndices) ? input.emptyIndices : [];
    const invalidIndices = Array.isArray(input.invalidIndices) ? input.invalidIndices : [];
    const invalidTokens = Array.isArray(input.invalidTokens) ? input.invalidTokens : [];

    if (emptyIndices.length > 0) {
      errors.push(`Existen campos de medición vacíos (posiciones: ${emptyIndices.join(', ')}).`);
    }
    if (invalidIndices.length > 0) {
      errors.push(`Existen campos de medición no numéricos (posiciones: ${invalidIndices.join(', ')}).`);
    }
    if (invalidTokens.length > 0) {
      errors.push(`Se encontraron valores no numéricos en el texto de mediciones: ${invalidTokens.slice(0, 6).join(', ')}.`);
    }

    const measurements = Array.isArray(input.measurements) ? input.measurements : [];
    if (measurements.length < MIN_MEASUREMENTS || measurements.length > MAX_MEASUREMENTS) {
      errors.push(`La cantidad de mediciones debe cumplir ${MIN_MEASUREMENTS} <= n <= ${MAX_MEASUREMENTS} (actual: ${measurements.length}).`);
    }

    if (errors.length > 0) {
      return { valid: false, errors, parsed: null };
    }

    return {
      valid: true,
      errors: [],
      parsed: {
        productName,
        productDesc,
        productUnit,
        li,
        vo,
        ls,
        measurements: measurements.slice()
      }
    };
  }

  /**
   * Calcula un cuantil lineal (método R-7 / estándar estadístico) sobre un arreglo ya ordenado.
   * @param {number[]} sorted
   * @param {number} p Proporción en [0, 1]
   * @returns {number}
   */
  function quantile(sorted, p) {
    if (sorted.length === 0) return NaN;
    if (sorted.length === 1) return sorted[0];
    const pos = p * (sorted.length - 1);
    const lower = Math.floor(pos);
    const upper = Math.ceil(pos);
    const weight = pos - lower;
    if (lower === upper) return sorted[lower];
    return sorted[lower] * (1 - weight) + sorted[upper] * weight;
  }

  /**
   * Calcula la media muestral, desviación estándar muestral, cuantiles,
   * valores atípicos, índices de capacidad y evaluación de conformidad.
   * @param {Object} data
   * @returns {Object}
   */
  function calculateSPC(data) {
    const { productName, productDesc, productUnit, li, vo, ls, measurements } = data;
    const n = measurements.length;
    const tolerance = ls - li;

    // 1. Media muestral: x̄ = (Σ x_i) / n
    const sum = measurements.reduce((acc, val) => acc + val, 0);
    const mean = sum / n;

    // 2. Desviación estándar muestral: s = sqrt( Σ (x_i - x̄)^2 / (n - 1) )
    const sqDiffSum = measurements.reduce((acc, val) => {
      const diff = val - mean;
      return acc + diff * diff;
    }, 0);
    const variance = sqDiffSum / (n - 1);
    const sd = Math.sqrt(variance);

    // 3. Rango de variabilidad natural: 6σ = 6 * s
    const sixSigma = 6 * sd;

    // 4. Estadísticos de orden y rango intercuartílico (IQR)
    const sorted = measurements.slice().sort((a, b) => a - b);
    const min = sorted[0];
    const max = sorted[n - 1];
    const q1 = quantile(sorted, 0.25);
    const median = quantile(sorted, 0.5);
    const q3 = quantile(sorted, 0.75);
    const iqr = q3 - q1;
    const iqrLowerFence = q1 - 1.5 * iqr;
    const iqrUpperFence = q3 + 1.5 * iqr;
    const sigmaLowerFence = mean - 3 * sd;
    const sigmaUpperFence = mean + 3 * sd;

    // 5. Detección de valores atípicos (IQR o media ± 3*s) y fuera de especificación
    const outliers = [];
    const measurementDetails = measurements.map((value, idx) => {
      const byIqr = value < iqrLowerFence || value > iqrUpperFence;
      const byThreeSigma = sd > 0 && (value < sigmaLowerFence || value > sigmaUpperFence);
      const isOutlier = byIqr || byThreeSigma;
      const belowLi = value < li;
      const aboveLs = value > ls;
      const outOfSpec = belowLi || aboveLs;

      if (isOutlier) {
        outliers.push({
          index: idx + 1,
          value,
          byIqr,
          byThreeSigma
        });
      }

      return {
        index: idx + 1,
        value,
        deviationFromVo: value - vo,
        belowLi,
        aboveLs,
        outOfSpec,
        byIqr,
        byThreeSigma,
        isOutlier
      };
    });

    const belowLiCount = measurementDetails.filter((d) => d.belowLi).length;
    const aboveLsCount = measurementDetails.filter((d) => d.aboveLs).length;
    const outOfSpecCount = belowLiCount + aboveLsCount;

    // 6. Índices de capacidad
    let cp;
    let cpl;
    let cpu;
    let cpk;
    let cpm;

    if (sd === 0) {
      const withinSpecs = mean >= li && mean <= ls;
      cp = withinSpecs ? Infinity : 0;
      cpl = mean >= li ? Infinity : -Infinity;
      cpu = mean <= ls ? Infinity : -Infinity;
      cpk = Math.min(cpl, cpu);
      const taguchiDispersion = Math.abs(mean - vo);
      cpm = taguchiDispersion === 0 ? Infinity : tolerance / (6 * taguchiDispersion);
    } else {
      cp = tolerance / (6 * sd);
      cpl = (mean - li) / (3 * sd);
      cpu = (ls - mean) / (3 * sd);
      cpk = Math.min(cpl, cpu);
      cpm = tolerance / (6 * Math.sqrt(variance + Math.pow(mean - vo, 2)));
    }

    // 7. Evaluación de conformidad y acciones de mejora
    const conformity = evaluateConformity({
      li,
      vo,
      ls,
      tolerance,
      mean,
      sd,
      sixSigma,
      cp,
      cpl,
      cpu,
      cpk,
      cpm,
      n,
      outOfSpecCount,
      belowLiCount,
      aboveLsCount,
      outliers,
      productUnit
    });

    return {
      timestamp: new Date().toISOString(),
      product: {
        name: productName,
        description: productDesc,
        unit: productUnit
      },
      specs: {
        li,
        vo,
        ls,
        tolerance
      },
      stats: {
        n,
        mean,
        variance,
        sd,
        sixSigma,
        min,
        max,
        q1,
        median,
        q3,
        iqr,
        iqrLowerFence,
        iqrUpperFence,
        sigmaLowerFence,
        sigmaUpperFence,
        belowLiCount,
        aboveLsCount,
        outOfSpecCount
      },
      indices: {
        cp,
        cpl,
        cpu,
        cpk,
        cpm
      },
      outliers,
      measurementDetails,
      conformity
    };
  }

  /**
   * Evalúa la conformidad integral del proceso y genera acciones de mejora específicas.
   */
  function evaluateConformity(ctx) {
    const {
      li,
      vo,
      ls,
      mean,
      sd,
      cp,
      cpl,
      cpu,
      cpk,
      cpm,
      n,
      outOfSpecCount,
      belowLiCount,
      aboveLsCount,
      outliers,
      productUnit
    } = ctx;

    // Clasificación potencial según Cp
    let cpCategory;
    let cpDescription;
    if (cp >= 1.33) {
      cpCategory = 'Proceso capaz (Cp >= 1.33)';
      cpDescription = 'La dispersión natural (6s) cabe con holgura dentro de la banda de tolerancia.';
    } else if (cp >= 1.0) {
      cpCategory = 'Proceso aceptable (1.00 <= Cp < 1.33)';
      cpDescription = 'La dispersión natural está ajustada al ancho de tolerancia; requiere control continuo.';
    } else {
      cpCategory = 'Proceso no capaz (Cp < 1.00)';
      cpDescription = 'La variabilidad natural (6s) supera la tolerancia (LS - LI), generando riesgo alto de piezas fuera de especificación.';
    }

    // Veredicto integral de conformidad (capacidad + centrado + cumplimiento de límites)
    let status;
    let cssClass;
    let summary;

    if (sd === 0 && outOfSpecCount === 0) {
      status = 'CONFORME (DISPERSIÓN NULA)';
      cssClass = 'conforme';
      summary = 'Todas las mediciones son idénticas y se encuentran dentro de especificación. Verifique la resolución del instrumento de medición.';
    } else if (outOfSpecCount > 0 || cp < 1.0 || cpk < 1.0) {
      status = 'NO CONFORME';
      cssClass = 'no-conforme';
      if (outOfSpecCount > 0) {
        summary = `El proceso presenta ${outOfSpecCount} de ${n} mediciones fuera de especificación y/o capacidad insuficiente (Cp = ${formatNum(cp)}, Cpk = ${formatNum(cpk)}).`;
      } else if (cp < 1.0) {
        summary = `El proceso no es capaz (Cp = ${formatNum(cp)} < 1.00): su dispersión natural excede la tolerancia permitida.`;
      } else {
        summary = `Aunque la dispersión potencial alcanza Cp = ${formatNum(cp)}, el descentrado de la media provoca Cpk = ${formatNum(cpk)} < 1.00.`;
      }
    } else if (cp < 1.33 || cpk < 1.33 || cpm < 1.0) {
      status = 'CONFORME CON OBSERVACIONES';
      cssClass = 'aceptable';
      summary = `Todas las mediciones están dentro de [${formatNum(li)}, ${formatNum(ls)}], pero el proceso es marginalmente capaz o presenta ligero descentrado (Cp = ${formatNum(cp)}, Cpk = ${formatNum(cpk)}, Cpm = ${formatNum(cpm)}).`;
    } else {
      status = 'CONFORME / PROCESO CAPAZ';
      cssClass = 'conforme';
      summary = `El proceso es capaz y centrado (Cp = ${formatNum(cp)} >= 1.33, Cpk = ${formatNum(cpk)} >= 1.33) y el 100% de las ${n} mediciones cumple con las especificaciones.`;
    }

    const bias = mean - vo;
    const biasDirection =
      Math.abs(bias) < 1e-12
        ? 'centrada exactamente en VO'
        : bias > 0
          ? `desplazada +${formatNum(bias)} ${productUnit} hacia LS`
          : `desplazada ${formatNum(bias)} ${productUnit} hacia LI`;

    const justification =
      `${cpDescription} La media muestral (x̄ = ${formatNum(mean)} ${productUnit}) está ${biasDirection} respecto al objetivo (VO = ${formatNum(vo)} ${productUnit}). ` +
      `Cpl = ${formatNum(cpl)}, Cpu = ${formatNum(cpu)}, Cpm = ${formatNum(cpm)}. ` +
      `Mediciones fuera de especificación: ${outOfSpecCount} (${belowLiCount} < LI, ${aboveLsCount} > LS).`;

    // Acciones de mejora contextualizadas
    const actions = [];

    if (outOfSpecCount > 0) {
      actions.push(
        `Contener y segregar de inmediato las ${outOfSpecCount} unidades fuera de especificación (${belowLiCount} por debajo de LI y ${aboveLsCount} por encima de LS) e inspeccionar el lote completo.`
      );
    }

    if (cp < 1.0) {
      actions.push(
        'Reducir la variabilidad de causas comunes (6s > LS - LI): revisar desgaste de herramientas, holguras mecánicas, estabilidad térmica, materia prima y repetibilidad del método de medición (estudio R&R).'
      );
    } else if (cp < 1.33) {
      actions.push(
        'Fortalecer el monitoreo con cartas de control (X̄-R o X̄-S) e implementar ajustes preventivos para llevar Cp por encima de 1.33.'
      );
    }

    if (Number.isFinite(cpk) && Number.isFinite(cp) && (cpk < 1.33 || Math.abs(cpl - cpu) > 0.2 || cpm < 1.0)) {
      const adjustDir = bias > 0 ? 'reducir' : 'incrementar';
      actions.push(
        `Re-centrar el proceso hacia el Valor Objetivo (VO = ${formatNum(vo)} ${productUnit}): la media actual (${formatNum(mean)} ${productUnit}) sugiere ${adjustDir} el ajuste nominal en aproximadamente ${formatNum(Math.abs(bias))} ${productUnit}.`
      );
    }

    if (outliers.length > 0) {
      const idxList = outliers.map((o) => `#${o.index} (${formatNum(o.value)})`).join(', ');
      actions.push(
        `Investigar causas especiales asociadas a los ${outliers.length} valores atípicos detectados (${idxList}): cambios de operador, lote de material, picos de energía o errores de lectura.`
      );
    }

    if (sd === 0) {
      actions.push(
        'Revisar la resolución del instrumento de medición (regla de discriminación 10:1 respecto a la tolerancia), ya que todas las lecturas resultaron idénticas.'
      );
    }

    if (status === 'CONFORME / PROCESO CAPAZ' && actions.length === 0) {
      actions.push(
        'Mantener el régimen actual de control estadístico mediante muestreo periódico y verificación preventiva del centrado respecto a VO.'
      );
    }

    return {
      status,
      cssClass,
      cpCategory,
      summary,
      justification,
      actions
    };
  }

  function formatNum(val, decimals = 4) {
    if (val === Infinity) return '∞';
    if (val === -Infinity) return '-∞';
    if (!Number.isFinite(val)) return '—';
    const abs = Math.abs(val);
    if (abs !== 0 && (abs >= 1e6 || abs < 1e-4)) {
      return val.toExponential(3);
    }
    return Number(val.toFixed(decimals)).toString();
  }

  return {
    MIN_MEASUREMENTS,
    MAX_MEASUREMENTS,
    parseMeasurementsText,
    parseMeasurementFields,
    validateInputs,
    calculateSPC,
    formatNum
  };
});
