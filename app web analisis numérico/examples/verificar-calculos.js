/**
 * Script de verificación automática (Node.js) para Control Estadístico de Proceso.
 * Verifica validaciones, fórmulas estadísticas, detección de atípicos,
 * evaluación de conformidad y genera un Informe PDF de ejemplo en disco.
 *
 * Uso: node examples/verificar-calculos.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const CEPStats = require('../js/stats.js');
const CEPPdf = require('../js/pdf-export.js');
const ejemplos = require('./caso-ejemplo.json');

function approxEqual(actual, expected, tol = 1e-9, label = '') {
  assert(
    Math.abs(actual - expected) <= tol,
    `${label}: esperado ${expected}, obtenido ${actual}`
  );
}

console.log('1. Verificando validaciones...');
const badSpecs = CEPStats.validateInputs({
  productName: 'Prueba',
  productUnit: 'mm',
  li: '10',
  vo: '10',
  ls: '12',
  measurements: new Array(15).fill(10.5)
});
assert.strictEqual(badSpecs.valid, false, 'Debe rechazar LI < VO < LS inválido');

const badCount = CEPStats.validateInputs({
  productName: 'Prueba',
  productUnit: 'mm',
  li: '9',
  vo: '10',
  ls: '11',
  measurements: [10, 10.1, 9.9]
});
assert.strictEqual(badCount.valid, false, 'Debe rechazar n < 10');

const badEmptyField = CEPStats.validateInputs({
  productName: 'Prueba',
  productUnit: 'mm',
  li: '9',
  vo: '10',
  ls: '11',
  measurements: new Array(10).fill(10),
  emptyIndices: [4]
});
assert.strictEqual(badEmptyField.valid, false, 'Debe rechazar campos vacíos');

console.log('2. Verificando caso capaz (n = 20)...');
const valCapaz = CEPStats.validateInputs(ejemplos.casoCapaz);
assert.strictEqual(valCapaz.valid, true, 'Caso capaz debe pasar validación');
const resCapaz = CEPStats.calculateSPC(valCapaz.parsed);

// Cálculo independiente de referencia
const xs = ejemplos.casoCapaz.measurements;
const n = xs.length;
const meanRef = xs.reduce((a, b) => a + b, 0) / n;
const sdRef = Math.sqrt(xs.reduce((a, b) => a + (b - meanRef) ** 2, 0) / (n - 1));
const cpRef = (10.10 - 9.90) / (6 * sdRef);
const cplRef = (meanRef - 9.90) / (3 * sdRef);
const cpuRef = (10.10 - meanRef) / (3 * sdRef);
const cpmRef = (10.10 - 9.90) / (6 * Math.sqrt(sdRef ** 2 + (meanRef - 10.00) ** 2));

approxEqual(resCapaz.stats.mean, meanRef, 1e-12, 'x̄ capaz');
approxEqual(resCapaz.stats.sd, sdRef, 1e-12, 's capaz');
approxEqual(resCapaz.stats.sixSigma, 6 * sdRef, 1e-12, '6σ capaz');
approxEqual(resCapaz.indices.cp, cpRef, 1e-12, 'Cp capaz');
approxEqual(resCapaz.indices.cpl, cplRef, 1e-12, 'Cpl capaz');
approxEqual(resCapaz.indices.cpu, cpuRef, 1e-12, 'Cpu capaz');
approxEqual(resCapaz.indices.cpm, cpmRef, 1e-12, 'Cpm capaz');
assert.strictEqual(resCapaz.conformity.cssClass, 'conforme');

console.log(`   x̄ = ${resCapaz.stats.mean.toFixed(4)} mm, s = ${resCapaz.stats.sd.toFixed(4)} mm`);
console.log(`   Cp = ${resCapaz.indices.cp.toFixed(4)}, Cpl = ${resCapaz.indices.cpl.toFixed(4)}, Cpu = ${resCapaz.indices.cpu.toFixed(4)}, Cpm = ${resCapaz.indices.cpm.toFixed(4)}`);
console.log(`   Dictamen: ${resCapaz.conformity.status}`);

console.log('3. Verificando caso no conforme con atípico (n = 20)...');
const valNc = CEPStats.validateInputs(ejemplos.casoNoConforme);
assert.strictEqual(valNc.valid, true);
const resNc = CEPStats.calculateSPC(valNc.parsed);
assert.strictEqual(resNc.conformity.cssClass, 'no-conforme');
assert(resNc.outliers.length >= 1, 'Debe detectar al menos 1 valor atípico (261.5)');
assert(resNc.conformity.actions.length >= 2, 'Debe proponer acciones de mejora');

console.log(`   x̄ = ${resNc.stats.mean.toFixed(4)} g, s = ${resNc.stats.sd.toFixed(4)} g, Cp = ${resNc.indices.cp.toFixed(4)}`);
console.log(`   Atípicos detectados: ${resNc.outliers.map((o) => `#${o.index}=${o.value}`).join(', ')}`);
console.log(`   Dictamen: ${resNc.conformity.status}`);

console.log('4. Generando Informe PDF de ejemplo...');
const outPdfPath = path.join(__dirname, 'informe-ejemplo.pdf');
const pdfBytes = CEPPdf.buildPdfBytes(resCapaz, null);
fs.writeFileSync(outPdfPath, pdfBytes);
const headerStr = Buffer.from(pdfBytes.slice(0, 8)).toString('ascii');
assert(headerStr.startsWith('%PDF-1.4'), 'El archivo generado debe tener cabecera %PDF-1.4 válida');
assert(Buffer.from(pdfBytes).includes('%%EOF'), 'El PDF debe finalizar con %%EOF');

console.log(`   PDF de ejemplo generado correctamente en: ${outPdfPath} (${pdfBytes.length} bytes)`);
console.log('TODAS LAS VERIFICACIONES PASARON CON ÉXITO.');
