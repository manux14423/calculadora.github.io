/**
 * Controlador principal de la interfaz CEP:
 * - Registro del Service Worker (sw.js) y estado online/offline
 * - Persistencia en localStorage
 * - Sincronización entre modo texto y campos individuales
 * - Validaciones, cálculo estadístico, gráfico Canvas y descarga PDF
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'cep_app_state_v1';

  // Casos de ejemplo listos para probar capacidad y no conformidad
  const EXAMPLES = {
    capaz: {
      productName: 'Eje cilíndrico de precisión M10',
      productUnit: 'mm',
      productDesc: 'Diámetro exterior medido en torno CNC Estación 2 (lote piloto de 20 piezas).',
      li: '9.90',
      vo: '10.00',
      ls: '10.10',
      measurements: [
        10.01, 9.99, 10.00, 10.02, 9.98,
        10.01, 10.00, 9.99, 10.01, 10.02,
        9.98, 10.00, 10.01, 9.99, 10.00,
        10.02, 9.99, 10.01, 10.00, 9.98
      ]
    },
    noConforme: {
      productName: 'Envase termoformado 250 ml',
      productUnit: 'g',
      productDesc: 'Control de masa neta en línea de llenado automático turno mañana.',
      li: '245',
      vo: '250',
      ls: '255',
      measurements: [
        251.2, 253.8, 254.9, 256.1, 252.4,
        249.5, 254.2, 255.4, 251.8, 253.0,
        252.7, 254.6, 250.9, 253.5, 255.8,
        252.1, 248.9, 254.0, 253.3, 261.5
      ]
    }
  };

  // Referencias al DOM
  const el = {
    form: document.getElementById('cep-form'),
    productName: document.getElementById('product-name'),
    productUnit: document.getElementById('product-unit'),
    productDesc: document.getElementById('product-desc'),
    specLi: document.getElementById('spec-li'),
    specVo: document.getElementById('spec-vo'),
    specLs: document.getElementById('spec-ls'),
    tolerancePreview: document.getElementById('tolerance-preview'),
    countBadge: document.getElementById('count-badge'),
    tabTextMode: document.getElementById('tab-text-mode'),
    tabFieldsMode: document.getElementById('tab-fields-mode'),
    panelTextMode: document.getElementById('panel-text-mode'),
    panelFieldsMode: document.getElementById('panel-fields-mode'),
    measurementsText: document.getElementById('measurements-text'),
    fieldsList: document.getElementById('measurement-fields-list'),
    btnAddField: document.getElementById('btn-add-field'),
    btnAddFiveFields: document.getElementById('btn-add-five-fields'),
    previewStatus: document.getElementById('preview-status'),
    previewTbody: document.getElementById('input-preview-tbody'),
    validationErrors: document.getElementById('validation-errors'),
    outlierWarnings: document.getElementById('outlier-warnings'),
    btnCalcular: document.getElementById('btn-calcular'),
    btnLimpiar: document.getElementById('btn-limpiar'),
    btnPdf: document.getElementById('btn-pdf'),
    btnEjemploCapaz: document.getElementById('btn-ejemplo-capaz'),
    btnEjemploNoConforme: document.getElementById('btn-ejemplo-no-conforme'),
    emptyResults: document.getElementById('empty-results'),
    resultsContent: document.getElementById('results-content'),
    conformityCard: document.getElementById('conformity-card'),
    conformityBadge: document.getElementById('conformity-badge'),
    conformityCpLevel: document.getElementById('conformity-cp-level'),
    conformitySummary: document.getElementById('conformity-summary'),
    conformityDetails: document.getElementById('conformity-details'),
    improvementBox: document.getElementById('improvement-box'),
    improvementList: document.getElementById('improvement-list'),
    resN: document.getElementById('res-n'),
    resMean: document.getElementById('res-mean'),
    resSd: document.getElementById('res-sd'),
    res6s: document.getElementById('res-6s'),
    resMinMax: document.getElementById('res-minmax'),
    resOos: document.getElementById('res-oos'),
    resCp: document.getElementById('res-cp'),
    resCpNote: document.getElementById('res-cp-note'),
    resCpl: document.getElementById('res-cpl'),
    resCpu: document.getElementById('res-cpu'),
    resCpm: document.getElementById('res-cpm'),
    resCpk: document.getElementById('res-cpk'),
    chartCanvas: document.getElementById('distribution-chart'),
    resultsOutliersBox: document.getElementById('results-outliers-box'),
    networkBadge: document.getElementById('network-badge'),
    networkText: document.getElementById('network-text'),
    swBadge: document.getElementById('sw-badge'),
    swText: document.getElementById('sw-text')
  };

  let inputMode = 'text'; // 'text' | 'fields'
  let lastResult = null;
  let hasCalculated = false;

  // =========================================================================
  // 1. Service Worker y estado de conectividad
  // =========================================================================
  function registerServiceWorker() {
    try {
      if (window.location.protocol === 'file:') {
        el.swBadge.classList.add('sw-ready');
        el.swText.textContent = 'Modo local directo (100% funcional)';
        return;
      }

      if (!('serviceWorker' in navigator)) {
        el.swText.textContent = 'Caché offline: no soportado';
        return;
      }

      window.addEventListener('load', () => {
        try {
          navigator.serviceWorker
            .register('./sw.js')
            .then((reg) => {
              if (reg.active) {
                el.swBadge.classList.add('sw-ready');
                el.swText.textContent = 'Caché offline: activo';
              } else {
                el.swText.textContent = 'Caché offline: instalando...';
              }

              reg.addEventListener('updatefound', () => {
                const newWorker = reg.installing;
                if (!newWorker) return;
                newWorker.addEventListener('statechange', () => {
                  if (newWorker.state === 'activated') {
                    el.swBadge.classList.add('sw-ready');
                    el.swText.textContent = 'Caché offline: listo';
                  }
                });
              });

              navigator.serviceWorker.ready
                .then(() => {
                  el.swBadge.classList.add('sw-ready');
                  el.swText.textContent = 'Caché offline: listo';
                })
                .catch(() => {});
            })
            .catch(() => {
              el.swText.textContent = 'Modo estándar (sin caché SW)';
            });
        } catch (_) {
          el.swText.textContent = 'Modo estándar (sin caché SW)';
        }
      });
    } catch (_) {
      el.swText.textContent = 'Modo estándar (sin caché SW)';
    }
  }

  function updateNetworkStatus() {
    const online = navigator.onLine;
    el.networkBadge.classList.toggle('online', online);
    el.networkBadge.classList.toggle('offline', !online);
    el.networkText.textContent = online ? 'En línea' : 'Sin conexión (modo local)';
  }

  // =========================================================================
  // 2. Gestión de campos individuales y modo texto
  // =========================================================================
  function getFieldValuesRaw() {
    return Array.from(el.fieldsList.querySelectorAll('input')).map((inp) => inp.value);
  }

  function renderMeasurementFields(valuesArray) {
    const count = Math.max(
      CEPStats.MIN_MEASUREMENTS,
      Math.min(CEPStats.MAX_MEASUREMENTS, valuesArray.length || CEPStats.MIN_MEASUREMENTS)
    );
    el.fieldsList.innerHTML = '';

    for (let i = 0; i < count; i++) {
      const val = valuesArray[i] !== undefined ? String(valuesArray[i]) : '';
      const row = document.createElement('div');
      row.className = 'field-item';

      const idxSpan = document.createElement('span');
      idxSpan.className = 'field-idx';
      idxSpan.textContent = `#${i + 1}`;

      const input = document.createElement('input');
      input.type = 'text';
      input.inputMode = 'decimal';
      input.placeholder = '0.00';
      input.value = val;
      input.setAttribute('aria-label', `Medición ${i + 1}`);
      input.addEventListener('input', onMeasurementsChanged);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn-remove-field';
      removeBtn.title = 'Eliminar campo';
      removeBtn.textContent = '×';
      removeBtn.addEventListener('click', () => removeFieldAt(i));

      row.appendChild(idxSpan);
      row.appendChild(input);
      row.appendChild(removeBtn);
      el.fieldsList.appendChild(row);
    }

    updateFieldButtonsState();
  }

  function updateFieldButtonsState() {
    const currentCount = el.fieldsList.querySelectorAll('input').length;
    el.btnAddField.disabled = currentCount >= CEPStats.MAX_MEASUREMENTS;
    el.btnAddFiveFields.disabled = currentCount >= CEPStats.MAX_MEASUREMENTS;
  }

  function addFields(amount) {
    const current = getFieldValuesRaw();
    const target = Math.min(CEPStats.MAX_MEASUREMENTS, current.length + amount);
    while (current.length < target) {
      current.push('');
    }
    renderMeasurementFields(current);
    onMeasurementsChanged();
  }

  function removeFieldAt(index) {
    const current = getFieldValuesRaw();
    if (current.length <= CEPStats.MIN_MEASUREMENTS) {
      // Mantiene el mínimo de 10 campos, limpiando el valor del seleccionado
      current[index] = '';
    } else {
      current.splice(index, 1);
    }
    renderMeasurementFields(current);
    onMeasurementsChanged();
  }

  function switchInputMode(targetMode) {
    if (targetMode === inputMode) return;

    if (targetMode === 'fields') {
      const parsed = CEPStats.parseMeasurementsText(el.measurementsText.value);
      const rawTokens = el.measurementsText.value.trim()
        ? el.measurementsText.value.trim().split(/[\s,;]+/).filter(Boolean)
        : [];
      const seed = (rawTokens.length > 0 ? rawTokens : parsed.values).slice(0, CEPStats.MAX_MEASUREMENTS);
      renderMeasurementFields(seed);
    } else {
      const rawFields = getFieldValuesRaw().map((v) => v.trim()).filter((v) => v !== '');
      el.measurementsText.value = rawFields.join(', ');
    }

    inputMode = targetMode;
    const isText = inputMode === 'text';

    el.tabTextMode.classList.toggle('active', isText);
    el.tabTextMode.setAttribute('aria-selected', String(isText));
    el.tabFieldsMode.classList.toggle('active', !isText);
    el.tabFieldsMode.setAttribute('aria-selected', String(!isText));

    el.panelTextMode.classList.toggle('hidden', !isText);
    el.panelFieldsMode.classList.toggle('hidden', isText);

    onMeasurementsChanged();
  }

  // =========================================================================
  // 3. Lectura de mediciones y vista previa en vivo
  // =========================================================================
  function readCurrentMeasurements() {
    if (inputMode === 'text') {
      const parsed = CEPStats.parseMeasurementsText(el.measurementsText.value);
      return {
        values: parsed.values,
        invalidTokens: parsed.invalidTokens,
        emptyIndices: [],
        invalidIndices: []
      };
    }

    const rawFields = getFieldValuesRaw();
    const parsed = CEPStats.parseMeasurementFields(rawFields);
    return {
      values: parsed.values,
      invalidTokens: [],
      emptyIndices: parsed.emptyIndices,
      invalidIndices: parsed.invalidIndices
    };
  }

  function updateTolerancePreview() {
    const li = Number(el.specLi.value);
    const vo = Number(el.specVo.value);
    const ls = Number(el.specLs.value);
    const unit = el.productUnit.value.trim() || 'u';

    if (
      el.specLi.value.trim() !== '' &&
      el.specVo.value.trim() !== '' &&
      el.specLs.value.trim() !== '' &&
      Number.isFinite(li) &&
      Number.isFinite(vo) &&
      Number.isFinite(ls)
    ) {
      if (li < vo && vo < ls) {
        el.tolerancePreview.textContent = `Tolerancia (LS - LI): ${CEPStats.formatNum(ls - li)} ${unit}  |  Relación LI < VO < LS correcta`;
        el.tolerancePreview.style.color = 'var(--success)';
      } else {
        el.tolerancePreview.textContent = 'Atención: debe cumplirse estrictamente LI < VO < LS.';
        el.tolerancePreview.style.color = 'var(--danger)';
      }
    } else {
      el.tolerancePreview.textContent = 'Tolerancia (LS - LI): —';
      el.tolerancePreview.style.color = '';
    }
  }

  function updateDataPreview() {
    const mData = readCurrentMeasurements();
    const n = mData.values.length;

    el.countBadge.textContent = `${n} / ${CEPStats.MAX_MEASUREMENTS} (mín. ${CEPStats.MIN_MEASUREMENTS})`;
    const countValid =
      n >= CEPStats.MIN_MEASUREMENTS &&
      n <= CEPStats.MAX_MEASUREMENTS &&
      mData.emptyIndices.length === 0 &&
      mData.invalidIndices.length === 0 &&
      mData.invalidTokens.length === 0;

    el.countBadge.classList.toggle('valid', countValid);
    el.countBadge.classList.toggle('invalid', !countValid);

    const li = Number(el.specLi.value);
    const vo = Number(el.specVo.value);
    const ls = Number(el.specLs.value);
    const hasSpecs =
      el.specLi.value.trim() !== '' &&
      el.specVo.value.trim() !== '' &&
      el.specLs.value.trim() !== '' &&
      li < vo &&
      vo < ls;

    el.previewStatus.textContent =
      n === 0 ? 'Sin datos' : `${n} ${n === 1 ? 'valor válido' : 'valores válidos'}`;

    if (n === 0) {
      el.previewTbody.innerHTML = '<tr><td colspan="4" class="empty-cell">Ingrese mediciones para visualizar la lista.</td></tr>';
      return;
    }

    const fragment = document.createDocumentFragment();
    mData.values.forEach((val, idx) => {
      const tr = document.createElement('tr');
      const tdIdx = document.createElement('td');
      tdIdx.className = 'num';
      tdIdx.textContent = String(idx + 1);

      const tdVal = document.createElement('td');
      tdVal.className = 'num';
      tdVal.textContent = CEPStats.formatNum(val);

      const tdDev = document.createElement('td');
      tdDev.className = 'num';
      tdDev.textContent = hasSpecs ? `${val - vo >= 0 ? '+' : ''}${CEPStats.formatNum(val - vo)}` : '—';

      const tdStatus = document.createElement('td');
      if (hasSpecs) {
        const span = document.createElement('span');
        if (val < li) {
          span.className = 'tag oos';
          span.textContent = '< LI';
        } else if (val > ls) {
          span.className = 'tag oos';
          span.textContent = '> LS';
        } else {
          span.className = 'tag ok';
          span.textContent = 'Dentro';
        }
        tdStatus.appendChild(span);
      } else {
        tdStatus.textContent = '—';
      }

      tr.appendChild(tdIdx);
      tr.appendChild(tdVal);
      tr.appendChild(tdDev);
      tr.appendChild(tdStatus);
      fragment.appendChild(tr);
    });

    el.previewTbody.innerHTML = '';
    el.previewTbody.appendChild(fragment);
  }

  function onMeasurementsChanged() {
    updateDataPreview();
    saveState();
  }

  // =========================================================================
  // 4. Cálculo, validaciones y renderizado de resultados
  // =========================================================================
  function showValidationErrors(errors) {
    el.validationErrors.innerHTML = `<strong>Corrija los siguientes puntos antes de calcular:</strong><ul>${errors
      .map((err) => `<li>${escapeHtml(err)}</li>`)
      .join('')}</ul>`;
    el.validationErrors.classList.remove('hidden');
  }

  function hideValidationErrors() {
    el.validationErrors.classList.add('hidden');
    el.validationErrors.innerHTML = '';
  }

  function renderOutlierAlerts(outliers) {
    if (!outliers || outliers.length === 0) {
      el.outlierWarnings.classList.add('hidden');
      el.resultsOutliersBox.classList.add('hidden');
      return;
    }

    const itemsHtml = outliers
      .map((o) => {
        const methods = [o.byIqr ? 'IQR' : '', o.byThreeSigma ? 'media ± 3·s' : ''].filter(Boolean).join(' y ');
        return `<li>Medición <strong>#${o.index}</strong> = <code>${CEPStats.formatNum(o.value)}</code> (criterio: ${methods})</li>`;
      })
      .join('');

    const html = `<strong>Advertencia de valores atípicos detectados (${outliers.length}):</strong> No impide el cálculo, pero revise posibles causas especiales:<ul>${itemsHtml}</ul>`;
    el.outlierWarnings.innerHTML = html;
    el.outlierWarnings.classList.remove('hidden');

    el.resultsOutliersBox.innerHTML = html;
    el.resultsOutliersBox.classList.remove('hidden');
  }

  function renderResults(result) {
    const { product, stats, indices, conformity, outliers } = result;
    const u = product.unit;

    el.emptyResults.classList.add('hidden');
    el.resultsContent.classList.remove('hidden');

    // Tarjeta de conformidad
    el.conformityCard.className = `conformity-card ${conformity.cssClass}`;
    el.conformityBadge.textContent = conformity.status;
    el.conformityCpLevel.textContent = conformity.cpCategory;
    el.conformitySummary.textContent = conformity.summary;
    el.conformityDetails.textContent = conformity.justification;

    if (conformity.actions.length > 0) {
      el.improvementBox.classList.remove('hidden');
      el.improvementList.innerHTML = conformity.actions.map((a) => `<li>${escapeHtml(a)}</li>`).join('');
    } else {
      el.improvementBox.classList.add('hidden');
    }

    // Estadígrafos
    el.resN.textContent = `${stats.n}`;
    el.resMean.textContent = `${CEPStats.formatNum(stats.mean)} ${u}`;
    el.resSd.textContent = `${CEPStats.formatNum(stats.sd)} ${u}`;
    el.res6s.textContent = `${CEPStats.formatNum(stats.sixSigma)} ${u}`;
    el.resMinMax.textContent = `${CEPStats.formatNum(stats.min)} / ${CEPStats.formatNum(stats.max)} ${u}`;
    el.resOos.textContent = `${stats.outOfSpecCount} de ${stats.n}`;

    // Índices de capacidad
    el.resCp.textContent = CEPStats.formatNum(indices.cp);
    el.resCpNote.textContent =
      indices.cp >= 1.33 ? 'Capaz (>= 1.33)' : indices.cp >= 1.0 ? 'Aceptable (>= 1.00)' : 'No capaz (< 1.00)';
    el.resCpl.textContent = CEPStats.formatNum(indices.cpl);
    el.resCpu.textContent = CEPStats.formatNum(indices.cpu);
    el.resCpm.textContent = CEPStats.formatNum(indices.cpm);
    el.resCpk.textContent = CEPStats.formatNum(indices.cpk);

    // Atípicos
    renderOutlierAlerts(outliers);

    // Gráfico en Canvas
    CEPChart.drawDistributionChart(el.chartCanvas, result);

    // Habilitar descarga PDF
    el.btnPdf.disabled = false;
  }

  function calculateAndRender() {
    const mData = readCurrentMeasurements();
    const validation = CEPStats.validateInputs({
      productName: el.productName.value,
      productDesc: el.productDesc.value,
      productUnit: el.productUnit.value,
      li: el.specLi.value,
      vo: el.specVo.value,
      ls: el.specLs.value,
      measurements: mData.values,
      emptyIndices: mData.emptyIndices,
      invalidIndices: mData.invalidIndices,
      invalidTokens: mData.invalidTokens
    });

    if (!validation.valid) {
      showValidationErrors(validation.errors);
      el.outlierWarnings.classList.add('hidden');
      return false;
    }

    hideValidationErrors();
    lastResult = CEPStats.calculateSPC(validation.parsed);
    hasCalculated = true;
    renderResults(lastResult);
    saveState();
    return true;
  }

  function clearAll() {
    el.productName.value = '';
    el.productUnit.value = 'mm';
    el.productDesc.value = '';
    el.specLi.value = '';
    el.specVo.value = '';
    el.specLs.value = '';
    el.measurementsText.value = '';
    renderMeasurementFields([]);

    lastResult = null;
    hasCalculated = false;
    el.btnPdf.disabled = true;

    hideValidationErrors();
    el.outlierWarnings.classList.add('hidden');
    el.resultsOutliersBox.classList.add('hidden');
    el.resultsContent.classList.add('hidden');
    el.emptyResults.classList.remove('hidden');

    updateTolerancePreview();
    updateDataPreview();

    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (_) {
      // Ignorar errores de almacenamiento privado
    }
  }

  function loadExample(key) {
    const ex = EXAMPLES[key];
    if (!ex) return;

    el.productName.value = ex.productName;
    el.productUnit.value = ex.productUnit;
    el.productDesc.value = ex.productDesc;
    el.specLi.value = ex.li;
    el.specVo.value = ex.vo;
    el.specLs.value = ex.ls;

    if (inputMode === 'fields') {
      renderMeasurementFields(ex.measurements);
    } else {
      el.measurementsText.value = ex.measurements.join(', ');
    }

    updateTolerancePreview();
    updateDataPreview();
    calculateAndRender();
  }

  // =========================================================================
  // 5. Persistencia en localStorage
  // =========================================================================
  function saveState() {
    try {
      const payload = {
        productName: el.productName.value,
        productUnit: el.productUnit.value,
        productDesc: el.productDesc.value,
        specLi: el.specLi.value,
        specVo: el.specVo.value,
        specLs: el.specLs.value,
        inputMode,
        measurementsText: el.measurementsText.value,
        fieldValues: getFieldValuesRaw(),
        hasCalculated
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (_) {
      // Ignorar si localStorage no está disponible
    }
  }

  function restoreState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        renderMeasurementFields([]);
        return;
      }
      const state = JSON.parse(raw);
      el.productName.value = state.productName || '';
      el.productUnit.value = state.productUnit || 'mm';
      el.productDesc.value = state.productDesc || '';
      el.specLi.value = state.specLi || '';
      el.specVo.value = state.specVo || '';
      el.specLs.value = state.specLs || '';
      el.measurementsText.value = state.measurementsText || '';

      renderMeasurementFields(Array.isArray(state.fieldValues) ? state.fieldValues : []);

      if (state.inputMode === 'fields') {
        inputMode = 'fields';
        el.tabTextMode.classList.remove('active');
        el.tabFieldsMode.classList.add('active');
        el.panelTextMode.classList.add('hidden');
        el.panelFieldsMode.classList.remove('hidden');
      }

      updateTolerancePreview();
      updateDataPreview();

      if (state.hasCalculated) {
        calculateAndRender();
      }
    } catch (_) {
      renderMeasurementFields([]);
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // =========================================================================
  // 6. Enlace de eventos e inicialización
  // =========================================================================
  function init() {
    registerServiceWorker();
    updateNetworkStatus();
    window.addEventListener('online', updateNetworkStatus);
    window.addEventListener('offline', updateNetworkStatus);

    [el.productName, el.productUnit, el.productDesc].forEach((node) => {
      node.addEventListener('input', () => {
        updateTolerancePreview();
        saveState();
      });
    });

    [el.specLi, el.specVo, el.specLs].forEach((node) => {
      node.addEventListener('input', () => {
        updateTolerancePreview();
        updateDataPreview();
        saveState();
      });
    });

    el.measurementsText.addEventListener('input', onMeasurementsChanged);
    el.tabTextMode.addEventListener('click', () => switchInputMode('text'));
    el.tabFieldsMode.addEventListener('click', () => switchInputMode('fields'));
    el.btnAddField.addEventListener('click', () => addFields(1));
    el.btnAddFiveFields.addEventListener('click', () => addFields(5));

    el.form.addEventListener('submit', (evt) => {
      evt.preventDefault();
      calculateAndRender();
    });

    el.btnLimpiar.addEventListener('click', clearAll);
    el.btnEjemploCapaz.addEventListener('click', () => loadExample('capaz'));
    el.btnEjemploNoConforme.addEventListener('click', () => loadExample('noConforme'));

    el.btnPdf.addEventListener('click', () => {
      if (!lastResult) return;
      const chartJpeg = CEPChart.renderChartAsJpeg(lastResult);
      CEPPdf.downloadReport(lastResult, chartJpeg);
    });

    let resizeTimer;
    window.addEventListener('resize', () => {
      if (!lastResult) return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        CEPChart.drawDistributionChart(el.chartCanvas, lastResult);
      }, 150);
    });

    restoreState();
    updateTolerancePreview();
    updateDataPreview();
  }

  init();
})();
