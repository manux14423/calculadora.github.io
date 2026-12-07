# Manual de Usuario — Control Estadístico de Proceso (CEP)

Aplicación web para el análisis de **Capacidad y Conformidad de Procesos**, diseñada con HTML, CSS y JavaScript puro para operar **100 % en línea y sin conexión a internet (offline)** tras la primera carga.

---

## 1. Estructura del proyecto

```text
├── index.html                   # Interfaz principal de la aplicación
├── manifest.json                # Manifiesto PWA para instalación y uso offline
├── sw.js                        # Service Worker para caché local de archivos
├── css/
│   └── styles.css               # Hoja de estilos responsiva
├── js/
│   ├── stats.js                 # Validaciones, estadígrafos, índices y conformidad
│   ├── chart.js                 # Gráfico Canvas 2D (histograma + curva normal)
│   ├── pdf-export.js            # Generador nativo de Informe PDF (sin CDN)
│   └── app.js                   # Lógica de interfaz, localStorage y registro de SW
├── examples/
│   ├── caso-ejemplo.json        # Datos de prueba listos (capaz y no conforme)
│   └── verificar-calculos.js    # Script de verificación en Node.js y PDF de prueba
└── docs/
    └── manual-usuario.md        # Este manual
```

---

## 2. Formas de abrir y publicar la aplicación (sin compilación)

La aplicación utiliza únicamente HTML, CSS y JavaScript puro, por lo que **no requiere instalación ni pasos previos de compilación**.

### A. Apertura directa en el navegador (`file://`)
1. Abre la carpeta del proyecto.
2. Haz doble clic sobre `index.html`.
3. Todas las funciones principales —ingreso de datos, validaciones, cálculos estadísticos, gráfico de distribución y descarga del Informe PDF— funcionan de inmediato sin comandos en terminal.
*(Nota: en `file://` el navegador desactiva el Service Worker por seguridad, pero el funcionamiento local sigue siendo 100 % operativo).*

### B. Publicación gratuita en línea para compartir con el profesor (HTTPS)

Al publicar la carpeta en un hosting estático gratuito obtienes un enlace público (`https://...`) que el profesor puede abrir con un clic y donde además se activa automáticamente el caché offline del Service Worker.

#### Opción 1 — Netlify Drop (más rápida, sin Git)
1. Ingresa a [https://app.netlify.com/drop](https://app.netlify.com/drop) en tu navegador.
2. Arrastra la carpeta completa del proyecto dentro del recuadro de carga.
3. En segundos recibirás un enlace público `https://....netlify.app` listo para compartir y probar.

#### Opción 2 — GitHub Pages
1. Crea un repositorio nuevo en GitHub y sube todos los archivos y carpetas del proyecto (`index.html`, `css/`, `js/`, `sw.js`, `manifest.json`, `examples/`, `docs/`).
2. Ve a **Settings → Pages** en tu repositorio.
3. En **Build and deployment → Source**, elige **Deploy from a branch**, selecciona la rama `main` y la carpeta `/ (root)`, y pulsa **Save**.
4. Tras unos segundos aparecerá la URL pública `https://<tu-usuario>.github.io/<tu-repositorio>/`.

### C. Servidor local (para probar el Service Worker en `localhost`)

Si deseas probar el caché del Service Worker localmente, sirve la carpeta en `http://localhost`:

- **Con Python:**
  ```bash
  python -m http.server 8080
  ```
- **Con Node.js:**
  ```bash
  npx serve . -l 8080
  ```
- **Con VS Code:** clic derecho en `index.html` → **Open with Live Server**.

Luego abre `http://localhost:8080`.

---

## 3. Cómo comprobar que funciona sin conexión (Modo Offline)

1. Sirve la aplicación con una de las opciones anteriores y ábrela en Chrome o Edge (`http://localhost:8080`).
2. Verifica en la esquina superior derecha que la insignia indique **`Caché offline: listo`** (o **`activo`**).
3. Abre **DevTools** (`F12`) → pestaña **Application** → **Service Workers**: verás `sw.js` en estado `activated and is running`.
4. En **DevTools** → pestaña **Network**, cambia la casilla **No throttling** a **Offline** (o desconecta tu Wi-Fi/red y detén el servidor).
5. Recarga la página (`F5`): la aplicación cargará completamente desde el caché local, calculará, dibujará el gráfico y generará el PDF sin internet.

---

## 4. Uso paso a paso de la aplicación

### Paso 1: Datos del producto o servicio
- **Nombre del producto / servicio** *(obligatorio)*: por ejemplo, `Eje cilíndrico de precisión M10`.
- **Unidad de medida** *(obligatorio)*: por ejemplo, `mm`, `g`, `ms`, `%`.
- **Descripción / Proceso evaluado** *(opcional)*: detalle de la máquina, turno o lote.

### Paso 2: Especificaciones técnicas
Ingresa valores numéricos cumpliendo estrictamente:
$$\text{LI} < \text{VO} < \text{LS}$$
- **LI**: Límite Inferior de especificación.
- **VO**: Valor Objetivo o nominal deseado.
- **LS**: Límite Superior de especificación.

La aplicación calcula automáticamente la tolerancia (`LS - LI`).

### Paso 3: Ingreso de mediciones (`10 <= n <= 40`)
Puedes elegir entre dos modos sincronizados:
1. **Texto separado (comas / espacios):** pega o escribe entre `10` y `40` números usando punto (`.`) para decimales, separados por coma, espacio, punto y coma o salto de línea.
2. **Lista de campos individuales:** permite editar cada medición en su casilla numerada, agregar campos hasta `40` o eliminar los sobrantes manteniendo mínimo `10`.

El contador superior muestra la cantidad actual (`n / 40`) y la tabla de vista previa indica si cada medición está dentro de `[LI, LS]` o fuera de especificación.

### Paso 4: Calcular, revisar atípicos y limpiar
- Presiona **Calcular Capacidad y Conformidad**.
- Si existe algún error (por ejemplo `LI >= VO`, `n < 10`, `n > 40`, campos vacíos o no numéricos), aparecerá un cuadro rojo detallando qué corregir.
- Si se detectan **valores atípicos** mediante el criterio **IQR** (`< Q1 - 1.5·IQR` o `> Q3 + 1.5·IQR`) o **`media ± 3·s`**, aparecerá una **advertencia amarilla** informativa sin bloquear el cálculo ni la descarga del PDF.
- La última sesión se guarda automáticamente en `localStorage`. Para reiniciar todo, pulsa **Limpiar**.

### Paso 5: Interpretación de resultados y gráfico
Se muestran:
- **Estadígrafos:** `n`, media muestral (`x̄`), desviación estándar muestral (`s`), rango natural `6σ = 6·s`, mínimo/máximo y conteo fuera de especificación.
- **Índices de capacidad:** `Cp`, `Cpl`, `Cpu` y `Cpm` (junto con `Cpk = min(Cpl, Cpu)` como referencia de centrado).
- **Evaluación de conformidad:**
  - `Cp >= 1.33`: Proceso capaz.
  - `1.00 <= Cp < 1.33`: Proceso aceptable (requiere vigilancia).
  - `Cp < 1.00`: Proceso no capaz.
  - Además, si existen mediciones fuera de `[LI, LS]` o `Cpk < 1.00`, el proceso se declara **NO CONFORME** y se proponen **acciones de mejora** específicas.
- **Gráfico de distribución:** histograma de frecuencias superpuesto con la curva normal ajustada y líneas verticales marcando `LI`, `VO`, `LS` y `x̄`.

### Paso 6: Descargar Informe PDF
Una vez ejecutado un cálculo válido, pulsa **Descargar Informe PDF**.
El informe se genera **100 % localmente** (sin depender de internet ni librerías externas) en formato A4 de 2 páginas e incluye:
1. Identificación del producto o servicio.
2. Especificaciones (`LI`, `VO`, `LS` y tolerancia).
3. Resultados estadísticos (`x̄`, `s`, `6σ`, `Cp`, `Cpl`, `Cpu`, `Cpm`).
4. Gráfico de distribución (histograma + curva normal).
5. Conclusión de conformidad justificada y acciones de mejora.
6. Tabla completa con las `n` mediciones registradas.

---

## 5. Fórmulas implementadas

- Media muestral:
  $$\bar{x} = \frac{\sum_{i=1}^{n} x_i}{n}$$
- Desviación estándar muestral:
  $$s = \sqrt{\frac{\sum_{i=1}^{n} (x_i - \bar{x})^2}{n - 1}}$$
- Rango de variabilidad natural:
  $$6\sigma = 6 \cdot s$$
- Capacidad potencial:
  $$C_p = \frac{LS - LI}{6 \cdot s}$$
- Capacidad unilateral inferior y superior:
  $$C_{pl} = \frac{\bar{x} - LI}{3 \cdot s}, \qquad C_{pu} = \frac{LS - \bar{x}}{3 \cdot s}$$
- Índice de Taguchi (capacidad respecto al valor objetivo):
  $$C_{pm} = \frac{LS - LI}{6 \sqrt{s^2 + (\bar{x} - VO)^2}}$$

---

## 6. Datos de prueba rápida y verificación automática

Dentro de la aplicación puedes hacer clic en **`Ejemplo Capaz (n=20)`** o **`Ejemplo No Conforme (n=20)`** para cargar datos al instante.

Si tienes **Node.js** instalado, también puedes ejecutar el script de verificación matemática y generación automática de PDF de prueba:
```bash
node examples/verificar-calculos.js
```
Este script valida las fórmulas, los casos de error, la detección de valores atípicos y genera `examples/informe-ejemplo.pdf`.
