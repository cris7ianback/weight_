# Weight

Aplicación de escritorio minimalista y liviana para **Windows** construida con **Go + Wails**, diseñada para visualizar tu espacio real en disco, limpiar gigabytes ocultos de forma segura, diagnosticar librerías del sistema, gestionar programas/arranque, actualizar software/drivers y monitorear hardware, procesos y puertos en vivo.

---

## Descarga rápida

Descarga desde [**Releases**](https://github.com/cris7ianback/weight_/releases/latest):
- **`weight-amd64-installer.exe`** — Instalador oficial en español para Windows (crea acceso directo en el Menú Inicio).
- **`weight.exe`** — Versión portable (no requiere instalación, abre con doble clic).

---

## Qué incluye Weight

### 0. Inicio y Diagnóstico Inteligente del Sistema
- **Panel de control de Inicio**: resumen visual de tu equipo, consumo en vivo de **CPU / RAM**, unidades montadas con barra de capacidad y accesos rápidos.
- **Detector de librerías y componentes faltantes**: comprueba automáticamente `winget` (*Windows Package Manager*), `Visual C++ Redistributable 2015–2022 (x64)`, `Microsoft Edge WebView2`, `.NET Desktop Runtime` y `PowerShell`, avisando si falta alguno y permitiendo **instalarlo en 1 clic**.
- **Menú contextual en el Explorador de Windows**: interruptor sin requerir UAC para agregar *"Analizar espacio con Weight"* al hacer clic derecho sobre cualquier carpeta.
- **Auto-actualizador integrado**: detecta versiones nuevas en GitHub Releases y permite actualizar Weight directamente desde la aplicación.

### 1. Discos — Analizador de espacio, Treemap y Snapshots
- **Escaneo concurrente en Go**: recorre miles de carpetas en paralelo ignorando enlaces simbólicos y *NTFS junctions* para no duplicar tamaños.
- **Mapa visual interactivo (*Treemap*) + Categorías**: visualiza bloques proporcionales clicables y barra de distribución por tipo de archivo (*Videos, ISOs/Juegos, Apps, Comprimidos, Imágenes, Código, Documentos*).
- **Comparador de crecimiento (*Snapshots*)**: guarda una huella ligera de cada escaneo y muestra cuánto creció o disminuyó cada carpeta (`+2.4 GB` / `−650 MB`).
- **Actualización instantánea en memoria**: al enviar archivos o carpetas a la Papelera, los tamaños se recalculan al instante sin re-escanear el disco.
- **Top 100, Olvidados (+1 año), Carpetas vacías y exportación CSV**.

### 2. Repetidos — Detector exacto con reglas inteligentes y vista previa
- Algoritmo de **3 etapas con 100% de precisión** (tamaño → hash parcial 8 KB → SHA-256 completo en paralelo).
- **Filtros por tipo de archivo** (*Imágenes, Videos, Documentos, Comprimidos, Código*) y **vista previa de miniaturas** para fotos duplicadas.
- **Selección inteligente**: *Conservar más antiguo*, *Conservar más reciente* o *Limpiar solo copias ubicadas en Descargas*.

### 3. Basura, Proyectos Dev y Sistema Windows
- **Temporales y cachés**: Papelera, temporales de Windows, DirectX/Shaders, navegadores (Chrome, Edge, Brave, Vivaldi, Firefox), cachés de paquetes (`npm`, `pip`, `go-build`, `NuGet`, `Yarn`, `pnpm`, `uv`, `Gradle`, `Maven`) y cachés de juegos/apps (Steam, Epic, Spotify, NVIDIA/AMD, Discord, Telegram).
- **Limpiador de Proyectos Dev**: encuentra carpetas pesadas regenerables (`node_modules`, `.venv`, `target` de Rust, `.next`, `obj` de .NET) indicando días de inactividad, más discos virtuales `ext4.vhdx` de **WSL2 / Docker**.
- **Espacio reservado del sistema**: mide archivos bloqueados como `hiberfil.sys`, `pagefile.sys`, `swapfile.sys` y `Windows.old`, permitiendo **desactivar la hibernación en 1 clic** para recuperar varios GB.

### 4. Programas — Desinstalador automático e Inicio de Windows
- **Desinstalador silencioso con iconos reales** y **Deep Uninstall** (limpieza de carpetas huérfanas en `AppData` y `ProgramData`).
- **Gestor de Inicio de Windows** sincronizado con `StartupApproved` del Administrador de tareas.

### 5. Actualizaciones — Software y Drivers WHQL
- **Software** vía `winget` (con instalador automático de `winget` si no está presente en el PC).
- **Drivers firmados (WHQL)** agrupados por hardware + asistentes oficiales de fabricantes (NVIDIA, AMD, Intel, Lenovo, Dell, HP, ASUS, MSI, Gigabyte, ASRock, Realtek).

### 6. Hardware, Procesos Agrupados y Puertos Locales
- **Especificaciones completas**: CPU, caché, GPU (VRAM real y temperatura), módulos RAM, placa madre/BIOS, salud SMART de discos, batería, red y audio + exportación **TXT**.
- **Procesos en vivo**: **% de CPU en tiempo real por proceso**, vista **agrupada por aplicación** (Chrome, VS Code, Discord) o individual, orden por RAM o CPU % y cierre en un clic.
- **Inspector de Puertos Locales**: lista todos los puertos TCP/TCP6 en escucha (`:3000`, `:5173`, `:8080`, etc.) con su proceso asociado y botón **Liberar puerto**.

---

## Compilar desde el código fuente

```bash
# Instalar dependencias del frontend
npm --prefix frontend install

# Compilar ejecutable de producción (build/bin/weight.exe)
wails build

# Ejecutar pruebas unitarias del backend en Go
go test -v ./...
```
