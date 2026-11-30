# Weight

Aplicación de escritorio minimalista y liviana para **Windows** construida con **Go + Wails**, diseñada para analizar el uso real de tus discos, liberar espacio de forma segura, gestionar programas e inicio de Windows, actualizar software/drivers y consultar el detalle completo de tu hardware.

---

## Descarga rápida

Descarga desde [**Releases**](https://github.com/cris7ianback/weight_/releases/latest):
- **`weight-amd64-installer.exe`** — Instalador oficial de Windows (crea acceso directo en el Menú Inicio).
- **`weight.exe`** — Versión portable (no requiere instalación, abre con doble clic).

---

## Qué incluye Weight

### 1. Discos — Analizador de espacio y carpetas más pesadas
- **Detección automática de unidades** (`C:\`, `D:\`, discos externos, etc.) con barra de capacidad usada/libre y selector de carpetas personalizadas.
- **Escaneo concurrente en Go**: recorre miles de carpetas en paralelo ignorando enlaces simbólicos y *NTFS junctions* de Windows para no duplicar tamaños ni entrar en bucles.
- **Navegación instantánea**: haz clic en cualquier carpeta para entrar al instante sin volver a escanear, navega con *breadcrumbs*, usa `Backspace` para subir y filtra por nombre o **Solo carpetas**.
- **Top 100 archivos más pesados**: encuentra en un clic los 100 archivos individuales más grandes de todo el disco o carpeta escaneada con su ruta completa.

### 2. Repetidos — Detector de archivos duplicados
- Algoritmo rápido de **3 etapas con 100% de precisión**:
  1. Agrupación por tamaño exacto en memoria (cero I/O).
  2. Hash parcial SHA-256 (inicio y fin de 8 KB).
  3. Hash SHA-256 completo en paralelo.
- Ordena los grupos por **espacio desperdiciado** y marca la copia más antigua como **Original**.
- Botón **Conservar 1 de cada grupo** para seleccionar automáticamente solo las copias extra y enviarlas de forma segura a la **Papelera de reciclaje**.

### 3. Basura — Limpiador seguro de temporales y cachés
Analiza y permite limpiar por categoría con etiquetas claras (**Seguro** / **Revisar**):
- **Papelera de reciclaje** de Windows.
- **Archivos temporales** de usuario, Windows, DirectX/Shaders, CrashDumps y Windows Update.
- **Caché de navegadores**: Chrome, Edge, Brave, Vivaldi y Firefox *(solo caché; no toca contraseñas ni historial)*.
- **Caché de desarrollo y paquetes**: `npm`, `pip`, `go-build`, `NuGet`, `Yarn`, `pnpm`, `uv`, `Gradle`, `Maven`, Discord y VS Code.
- **Instaladores y residuos en Descargas**: `.exe`, `.msi`, `.msix`, `.tmp`, `.crdownload`, `.bak`, `.old`, `.dmp` y `.log` grandes *(se envían a la Papelera por seguridad)*.

### 4. Programas — Desinstalador automático e Inicio de Windows
- **Desinstalador con iconos reales**: lista todos los programas instalados (64-bit, 32-bit y usuario) ordenados por peso, nombre o fecha con búsqueda en vivo.
- **Desinstalación silenciosa automática**: usa `QuietUninstallString` o aplica flags silenciosos según el instalador (MSI, Inno Setup, Squirrel/Electron, NSIS) y actualiza la lista automáticamente al finalizar.
- **Limpieza de residuos (*Deep Uninstall*)**: tras desinstalar un programa, busca carpetas huérfanas en `AppData\Local`, `AppData\Roaming`, `ProgramData` y la carpeta de instalación para enviarlas a la Papelera.
- **Gestor de Inicio de Windows**: visualiza y activa/desactiva las aplicaciones que arrancan al encender la PC usando el mecanismo nativo `StartupApproved` de Windows (sincronizado con el Administrador de tareas).

### 5. Actualizaciones — Software y Drivers por hardware
- **Software** (vía `winget`): detecta programas desactualizados, marca los **Muy obsoletos** (versión mayor atrasada o 5+ menores) y permite actualizar uno por uno o todos juntos.
- **Drivers por hardware**: agrupa tus controladores por categoría (**Gráficos**, **Red**, **Audio**, **Bluetooth**, **Almacenamiento**, **USB**), detecta drivers muy obsoletos (+3 años) y permite instalar actualizaciones oficiales firmadas (WHQL) por dispositivo o categoría.
- **Herramientas oficiales del fabricante**: detecta tu hardware real (NVIDIA, AMD, Intel, Lenovo, Dell, HP, ASUS, MSI, Gigabyte, ASRock, Realtek) y ofrece descarga/instalación de sus asistentes oficiales o acceso directo a su portal de soporte.

### 6. Hardware — Ficha detallada del equipo
- **Equipo y Sistema**: fabricante, modelo, número de serie, versión/Build de Windows, tiempo encendido (*uptime*) y salud real de batería (%) en notebooks.
- **CPU**: modelo, socket, núcleos/hilos, frecuencia actual/máxima, caché L2 y L3 y uso actual.
- **GPU**: modelo, procesador gráfico, **VRAM real** (incluyendo GPUs de >4 GB), resolución/Hz, temperatura (`nvidia-smi`) y versión/fecha de driver.
- **Memoria RAM**: total, barra de uso actual, slots ocupados/totales y detalle por módulo (DDR3/DDR4/DDR5, MHz, voltaje, fabricante, slot y número de parte).
- **Placa madre y BIOS**: fabricante, modelo, revisión, serial y datos de BIOS.
- **Almacenamiento, Red y Audio**: modelo, bus (`NVMe/SATA`), tipo (`SSD/HDD`), salud, temperatura SMART, desgaste (%) y horas de uso; adaptadores de red (IPv4, velocidad, MAC) y dispositivos de audio.

---

## Seguridad y privacidad
- **100% local**: no envía telemetría ni datos de tus archivos a servidores externos.
- **Eliminación segura**: los archivos duplicados, residuos de desinstalación e instaladores en Descargas se envían a la **Papelera de reciclaje de Windows** para que siempre puedas restaurarlos.
- **Fuentes oficiales**: las actualizaciones de software usan `winget` y los drivers provienen únicamente de paquetes firmados oficialmente o portales directos del fabricante.

---

## Compilar desde el código fuente

### Requisitos
- **Windows 10 / 11** (con Microsoft Edge WebView2, preinstalado en Windows 11).
- **Go 1.22+**
- **Node.js 18+**
- **Wails CLI v2** (`go install github.com/wailsapp/wails/v2/cmd/wails@latest`)

### Comandos
```bash
# Instalar dependencias del frontend
npm --prefix frontend install

# Ejecutar pruebas unitarias del backend en Go
go test -v ./...

# Compilar ejecutable de producción (build/bin/weight.exe)
wails build
```
