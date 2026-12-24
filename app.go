package main

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"sync"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// App struct exposes methods bound to the Wails frontend.
type App struct {
	ctx             context.Context
	initialScanPath string

	mu              sync.Mutex
	scanCancel      context.CancelFunc
	swUpgradeCancel context.CancelFunc
	scanning        bool
	lastResult      *ScanResult
}

// NewApp creates a new App application struct.
func NewApp(initialPath ...string) *App {
	initPath := ""
	if len(initialPath) > 0 {
		initPath = initialPath[0]
	}
	return &App{
		initialScanPath: initPath,
	}
}

// startup is called when the app starts.
func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	// Warm initial CPU delta sample so first live process query already has baseline
	_ = sampleSystemCPUPercent()
}

// ConsumeInitialScanPath returns the CLI folder argument (e.g. from Windows Explorer context menu) once.
func (a *App) ConsumeInitialScanPath() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	p := a.initialScanPath
	a.initialScanPath = ""
	return p
}

// GetDrives returns all available local/removable/network drives on Windows.
func (a *App) GetDrives() ([]DriveInfo, error) {
	return listWindowsDrives()
}

// GetSavedSnapshots returns lightweight metadata of previously scanned roots for growth indicators.
func (a *App) GetSavedSnapshots() map[string]DiskSnapshot {
	return GetSavedSnapshotsSummary()
}

// SelectFolder opens a native folder chooser dialog and returns the selected path.
func (a *App) SelectFolder() (string, error) {
	return runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Selecciona una carpeta para analizar",
	})
}

// StartScan begins an asynchronous concurrent scan of the given path.
// Progress is emitted via "scan:progress", and completion via "scan:complete" or "scan:error".
func (a *App) StartScan(rootPath string) error {
	if rootPath == "" {
		return errors.New("la ruta no puede estar vacía")
	}

	a.mu.Lock()
	if a.scanCancel != nil {
		a.scanCancel()
	}
	scanCtx, cancel := context.WithCancel(a.ctx)
	a.scanCancel = cancel
	a.scanning = true
	a.mu.Unlock()

	go func() {
		result, err := ScanDirectory(scanCtx, rootPath, func(p ScanProgress) {
			runtime.EventsEmit(a.ctx, "scan:progress", p)
		})

		if err == nil && result != nil {
			result.PrevSnapshot = RecordAndCompareSnapshot(result)
		}

		a.mu.Lock()
		a.scanning = false
		if err == nil && result != nil {
			a.lastResult = result
		}
		a.mu.Unlock()

		if err != nil {
			runtime.EventsEmit(a.ctx, "scan:error", err.Error())
			return
		}

		view := result.BuildFolderView(result.Root.Path)
		runtime.EventsEmit(a.ctx, "scan:complete", view)
	}()

	return nil
}

// CancelScan stops the currently running scan, returning partial results collected so far.
func (a *App) CancelScan() {
	a.mu.Lock()
	cancel := a.scanCancel
	a.mu.Unlock()
	if cancel != nil {
		cancel()
	}
}

// GetFolderView returns the sorted contents of any scanned folder instantaneously.
func (a *App) GetFolderView(path string) (*FolderView, error) {
	a.mu.Lock()
	res := a.lastResult
	a.mu.Unlock()

	if res == nil {
		return nil, errors.New("todavía no se ha realizado ningún escaneo")
	}

	return res.BuildFolderView(path), nil
}

// OpenInExplorer opens the folder or highlights the file in Windows Explorer.
func (a *App) OpenInExplorer(path string) error {
	if path == "recycle://all" {
		return exec.Command("explorer.exe", "shell:RecycleBinFolder").Start()
	}
	info, err := os.Stat(path)
	if err != nil {
		return err
	}
	if info.IsDir() {
		return exec.Command("explorer.exe", path).Start()
	}
	return exec.Command("explorer.exe", "/select,", path).Start()
}

// ScanJunk analyzes common Windows temporary, cache, developer, and leftover junk files.
func (a *App) ScanJunk() (*JunkScanResult, error) {
	return ScanJunkFiles(a.ctx)
}

// CleanJunk removes the selected junk items and/or empties the Recycle Bin.
func (a *App) CleanJunk(req CleanRequest) (*CleanResult, error) {
	return CleanJunkItems(req), nil
}

// ScanDevProjects searches common workspace roots (or customRoot) for heavy regenerable build/dependency folders.
func (a *App) ScanDevProjects(customRoot string) (*DevProjectsScanResult, error) {
	return ScanDevProjects(a.ctx, customRoot)
}

// GetSystemSpace inspects hidden Windows OS files (hiberfil.sys, pagefile.sys, Windows.old, etc.).
func (a *App) GetSystemSpace() (*SystemSpaceReport, error) {
	return GetSystemSpaceReport(a.ctx)
}

// SetHibernation enables or disables Windows Hibernation (hiberfil.sys) safely via UAC.
func (a *App) SetHibernation(enable bool) (*UpgradeResult, error) {
	return SetHibernationEnabled(a.ctx, enable)
}

// OpenStorageSettings opens Windows Storage Sense / Temporary files settings.
func (a *App) OpenStorageSettings() error {
	return exec.Command("cmd", "/c", "start", "ms-settings:storagesense").Start()
}

// FindDuplicates detects byte-identical files in the most recently scanned drive or folder.
func (a *App) FindDuplicates(minSizeBytes int64) (*DuplicateScanResult, error) {
	a.mu.Lock()
	res := a.lastResult
	a.mu.Unlock()

	if res == nil {
		return nil, errors.New("primero escanea un disco o carpeta")
	}

	return FindDuplicatesInResult(a.ctx, res, minSizeBytes)
}

// GetImagePreview returns a base64 data URI for previewing an image file (up to 12 MB).
func (a *App) GetImagePreview(path string) (string, error) {
	return GetImagePreviewDataURI(path)
}

// TrashFiles safely moves the selected files or folders to the Windows Recycle Bin
// and immediately updates the in-memory scan tree so weights refresh without re-scanning.
func (a *App) TrashFiles(paths []string) (*CleanResult, error) {
	res := MoveItemsToRecycleBin(a.ctx, paths)
	if res.DeletedItems > 0 {
		a.mu.Lock()
		if a.lastResult != nil {
			a.lastResult.RemovePaths(paths)
		}
		a.mu.Unlock()
	}
	return res, nil
}

// CheckSystemDiagnostics inspects winget, WebView2, VC++ Redistributable, .NET, Admin mode, and Explorer menu.
func (a *App) CheckSystemDiagnostics() (*SystemDiagnostics, error) {
	return CheckSystemDependencies(a.ctx)
}

// InstallDependency automatically installs or repairs a missing system dependency (winget, vcredist, webview2, dotnet).
func (a *App) InstallDependency(depID string) (*UpgradeResult, error) {
	return InstallSystemDependency(a.ctx, depID)
}

// ToggleExplorerMenu adds or removes "Analizar espacio con Weight" in Windows Explorer folder right-click menu.
func (a *App) ToggleExplorerMenu(enable bool) (*UpgradeResult, error) {
	return SetExplorerContextMenu(enable)
}

// RestartAsAdmin relaunches Weight requesting Administrator elevation via Windows UAC.
func (a *App) RestartAsAdmin() (*UpgradeResult, error) {
	return RelaunchAsAdmin()
}

// CheckAppUpdate checks GitHub Releases for a newer version of Weight.
func (a *App) CheckAppUpdate() (*AppUpdateInfo, error) {
	return CheckAppUpdate(a.ctx)
}

// InstallAppUpdate downloads and applies the latest Weight update silently in-place.
func (a *App) InstallAppUpdate(installerURL, portableURL, releaseURL string) (*UpgradeResult, error) {
	return InstallAppUpdate(a.ctx, installerURL, portableURL, releaseURL)
}

// CheckSoftware lists outdated and very obsolete installed software via winget.
func (a *App) CheckSoftware() (*SoftwareScanResult, error) {
	return CheckSoftwareUpdates(a.ctx)
}

// UpgradeSoftware updates a single software package silently in-app and streams progress via "software:upgrade-progress".
func (a *App) UpgradeSoftware(id, name string) (*UpgradeResult, error) {
	a.mu.Lock()
	if a.swUpgradeCancel != nil {
		a.swUpgradeCancel()
	}
	uCtx, cancel := context.WithCancel(a.ctx)
	a.swUpgradeCancel = cancel
	a.mu.Unlock()

	defer func() {
		a.mu.Lock()
		a.swUpgradeCancel = nil
		a.mu.Unlock()
	}()

	return UpgradeSoftwareByID(uCtx, id, name, func(p SoftwareUpgradeProgress) {
		runtime.EventsEmit(a.ctx, "software:upgrade-progress", p)
	})
}

// UpgradeSoftwareQueue updates selected (or all) software packages sequentially in-app with streaming progress.
func (a *App) UpgradeSoftwareQueue(targets []SoftwarePackageTarget) (*SoftwareBatchResult, error) {
	a.mu.Lock()
	if a.swUpgradeCancel != nil {
		a.swUpgradeCancel()
	}
	uCtx, cancel := context.WithCancel(a.ctx)
	a.swUpgradeCancel = cancel
	a.mu.Unlock()

	defer func() {
		a.mu.Lock()
		a.swUpgradeCancel = nil
		a.mu.Unlock()
	}()

	return UpgradeSoftwareBatch(uCtx, targets, func(p SoftwareUpgradeProgress) {
		runtime.EventsEmit(a.ctx, "software:upgrade-progress", p)
	})
}

// CancelSoftwareUpgrade stops an active in-app software upgrade or queue.
func (a *App) CancelSoftwareUpgrade() {
	a.mu.Lock()
	cancel := a.swUpgradeCancel
	a.mu.Unlock()
	if cancel != nil {
		cancel()
	}
}

// CheckDrivers audits installed Windows drivers and flags outdated/obsolete ones by age.
func (a *App) CheckDrivers() (*DriverScanResult, error) {
	return CheckInstalledDrivers(a.ctx)
}

// CheckWindowsDriverUpdates queries Windows Update for official pending driver updates.
func (a *App) CheckWindowsDriverUpdates() (*DriverUpdateCheckResult, error) {
	return CheckWindowsDriverUpdates(a.ctx)
}

// SearchCatalogDrivers checks Microsoft Update Catalog directly by Hardware ID for newer WHQL .cab driver packages.
func (a *App) SearchCatalogDrivers(problems []ProblemDevice, drivers []DriverInfo) map[string]CatalogDriverMatch {
	return SearchCatalogUpdatesBatch(a.ctx, problems, drivers)
}

// UpdateSingleDeviceInApp searches Microsoft Update Catalog for a single device and downloads/installs it right inside Weight.
func (a *App) UpdateSingleDeviceInApp(req SingleDeviceUpdateRequest) (*UpgradeResult, error) {
	return SearchAndInstallDeviceDriverInApp(a.ctx, req, func(p DriverInstallProgress) {
		runtime.EventsEmit(a.ctx, "driver:install-progress", p)
	})
}

// OpenWindowsDriverSettings opens Windows Update optional driver updates settings.
func (a *App) OpenWindowsDriverSettings() error {
	return OpenWindowsUpdateDrivers()
}

// InstallWindowsDriverUpdates triggers an elevated official driver installation for all pending drivers.
func (a *App) InstallWindowsDriverUpdates() (*UpgradeResult, error) {
	return InstallDriverUpdatesByIDs(a.ctx, nil, "todos los drivers pendientes")
}

// InstallDriversByIDs installs specific hardware driver updates by their UpdateIDs.
func (a *App) InstallDriversByIDs(updateIDs []string, label string) (*UpgradeResult, error) {
	return InstallDriversWithProgress(a.ctx, DriverInstallRequest{
		UpdateIDs:          updateIDs,
		Label:              label,
		CreateRestorePoint: false,
	}, func(p DriverInstallProgress) {
		runtime.EventsEmit(a.ctx, "driver:install-progress", p)
	})
}

// InstallDriversAdvanced installs official WHQL drivers with live progress events and optional Restore Point.
func (a *App) InstallDriversAdvanced(req DriverInstallRequest) (*UpgradeResult, error) {
	return InstallDriversWithProgress(a.ctx, req, func(p DriverInstallProgress) {
		runtime.EventsEmit(a.ctx, "driver:install-progress", p)
	})
}

// CreateDriverRestorePoint creates an official Windows System Restore Point manually.
func (a *App) CreateDriverRestorePoint() (*UpgradeResult, error) {
	return CreateSystemRestorePoint(a.ctx)
}

// BackupDrivers opens a folder chooser and exports all third-party installed Windows drivers to that folder.
func (a *App) BackupDrivers() (*UpgradeResult, error) {
	dest, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Elige dónde guardar la copia de seguridad de tus drivers",
	})
	if err != nil || dest == "" {
		return &UpgradeResult{Success: false, Message: ""}, nil
	}
	return BackupInstalledDrivers(a.ctx, dest)
}

// InstallDriverInfFolder opens a folder chooser and installs .inf driver packages inside it via pnputil.
func (a *App) InstallDriverInfFolder() (*UpgradeResult, error) {
	src, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Selecciona la carpeta que contiene el driver (.inf)",
	})
	if err != nil || src == "" {
		return &UpgradeResult{Success: false, Message: ""}, nil
	}
	return InstallDriverFromFolder(a.ctx, src)
}

// RescanHardware triggers Windows PnP hardware re-enumeration (pnputil /scan-devices).
func (a *App) RescanHardware() (*UpgradeResult, error) {
	return RescanPnPHardware(a.ctx)
}

// OpenDeviceManager opens Windows Device Manager (devmgmt.msc).
func (a *App) OpenDeviceManager() error {
	return OpenDeviceManager()
}

// AnalyzeDriverStore inspects third-party oemXX.inf packages in DriverStore and finds old unused ones.
func (a *App) AnalyzeDriverStore() (*DriverStoreReport, error) {
	return AnalyzeDriverStore(a.ctx)
}

// CleanDriverStorePackages safely deletes selected unused oemXX.inf packages from DriverStore.
func (a *App) CleanDriverStorePackages(publishedNames []string) (*UpgradeResult, error) {
	return RemoveDriverStorePackages(a.ctx, publishedNames)
}

// LaunchLocalTool opens an installed OEM tool executable or official URL.
func (a *App) LaunchLocalTool(target string) error {
	if target == "" {
		return errors.New("ruta vacía")
	}
	if len(target) > 8 && (target[:8] == "https://" || target[:7] == "http://") {
		return OpenURLInBrowser(target)
	}
	return exec.Command(target).Start()
}

// GetHardware collects complete hardware specifications for the local PC.
func (a *App) GetHardware() (*SystemHardwareReport, error) {
	return GetSystemHardware(a.ctx)
}

// OpenURL opens an official manufacturer support URL in the default browser.
func (a *App) OpenURL(rawURL string) error {
	return OpenURLInBrowser(rawURL)
}

// InstallManufacturerUpdater installs or updates an official OEM driver assistant silently via winget.
func (a *App) InstallManufacturerUpdater(wingetID string) (*UpgradeResult, error) {
	return InstallOfficialVendorTool(a.ctx, wingetID, func(p SoftwareUpgradeProgress) {
		runtime.EventsEmit(a.ctx, "software:upgrade-progress", p)
	})
}

// GetInstalledApps returns all uninstallable Windows programs sorted by size (<15ms native registry).
func (a *App) GetInstalledApps() (*InstalledAppsResult, error) {
	return ListInstalledApps(a.ctx)
}

// GetIconsBatch extracts base64 PNG icons asynchronously for apps or startup items.
func (a *App) GetIconsBatch(reqs []IconRequest) (map[string]string, error) {
	return ExtractIconsBatch(a.ctx, reqs)
}

// UninstallApp runs automatic silent uninstallation for a program and waits for completion.
func (a *App) UninstallApp(appName, quietUninstallString, uninstallString string, isUserScoped bool) (*UpgradeResult, error) {
	return RunAppUninstaller(a.ctx, appName, quietUninstallString, uninstallString, isUserScoped)
}

// FindLeftovers scans AppData/ProgramData/InstallLocation for orphaned folders after uninstalling an app.
func (a *App) FindLeftovers(appName, installLocation string) []JunkItem {
	return FindAppLeftovers(a.ctx, appName, installLocation)
}

// GetLargestFiles returns the top N largest individual files across the most recently scanned drive/folder.
func (a *App) GetLargestFiles(limit int) ([]ItemView, error) {
	a.mu.Lock()
	res := a.lastResult
	a.mu.Unlock()
	if res == nil {
		return nil, errors.New("primero escanea un disco o carpeta")
	}
	return res.GetLargestFiles(limit), nil
}

// GetStartupItems lists programs configured to launch at Windows startup.
func (a *App) GetStartupItems() (*StartupListResult, error) {
	return ListStartupItems(a.ctx)
}

// ToggleStartupItem enables or disables a Windows startup item safely via StartupApproved.
func (a *App) ToggleStartupItem(name, scope string, enabled bool) (*UpgradeResult, error) {
	return SetStartupItemEnabled(a.ctx, name, scope, enabled)
}

// GetOldLargeFiles returns large files (>= minBytes) not modified in olderThanDays days.
func (a *App) GetOldLargeFiles(limit int, minBytes int64, olderThanDays int) ([]ItemView, error) {
	a.mu.Lock()
	res := a.lastResult
	a.mu.Unlock()
	if res == nil {
		return nil, errors.New("primero escanea un disco o carpeta")
	}
	return res.GetOldLargeFiles(limit, minBytes, olderThanDays), nil
}

// GetEmptyDirs returns empty directories across the most recently scanned drive/folder.
func (a *App) GetEmptyDirs(limit int) ([]ItemView, error) {
	a.mu.Lock()
	res := a.lastResult
	a.mu.Unlock()
	if res == nil {
		return nil, errors.New("primero escanea un disco o carpeta")
	}
	return res.GetEmptyDirs(limit), nil
}

// OpenTerminalAt opens a PowerShell window at the given folder (or parent folder if path is a file).
func (a *App) OpenTerminalAt(path string) error {
	dir := path
	if info, err := os.Stat(path); err == nil && !info.IsDir() {
		dir = filepath.Dir(path)
	}
	cmd := exec.Command("cmd", "/c", "start", "powershell.exe", "-NoExit", "-Command", "Set-Location -LiteralPath '"+dir+"'")
	return cmd.Start()
}

// SaveReport opens a native Save File dialog and writes the exported CSV/TXT report.
func (a *App) SaveReport(defaultName, content string) (string, error) {
	ext := filepath.Ext(defaultName)
	pattern := "*.txt"
	filterName := "Archivo de texto (*.txt)"
	if ext == ".csv" {
		pattern = "*.csv"
		filterName = "Archivo CSV (*.csv)"
	}

	dest, err := runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{
		Title:           "Exportar reporte",
		DefaultFilename: defaultName,
		Filters: []runtime.FileFilter{
			{DisplayName: filterName, Pattern: pattern},
			{DisplayName: "Todos los archivos (*.*)", Pattern: "*.*"},
		},
	})
	if err != nil || dest == "" {
		return "", err
	}
	// Prepend UTF-8 BOM for clean Excel CSV opening in Spanish Windows
	bom := []byte{0xEF, 0xBB, 0xBF}
	if err := os.WriteFile(dest, append(bom, []byte(content)...), 0o644); err != nil {
		return "", err
	}
	return dest, nil
}

// GetProcesses returns live top running processes, grouped apps, and CPU/RAM usage.
func (a *App) GetProcesses() (*ProcessListResult, error) {
	return GetLiveProcesses(a.ctx)
}

// KillProcess terminates a running process by PID.
func (a *App) KillProcess(pid int) (*UpgradeResult, error) {
	return KillProcessByPID(a.ctx, pid)
}

// KillProcessGroup terminates all running processes belonging to a given app name.
func (a *App) KillProcessGroup(appName string) (*UpgradeResult, error) {
	return KillProcessByName(a.ctx, appName)
}

// GetListeningPorts returns all local TCP/TCP6 listening ports mapped to their process.
func (a *App) GetListeningPorts() (*PortListResult, error) {
	return GetListeningPorts(a.ctx)
}

// SearchGlobal searches all scanned files and folders by substring or wildcard (*.mp4).
func (a *App) SearchGlobal(query string, limit int) ([]ItemView, error) {
	a.mu.Lock()
	res := a.lastResult
	a.mu.Unlock()
	if res == nil {
		return nil, errors.New("primero escanea un disco o carpeta")
	}
	return res.SearchGlobal(query, limit), nil
}

// GetStoreApps lists removable Microsoft Store (AppX) applications.
func (a *App) GetStoreApps() (*StoreAppsResult, error) {
	return ListStoreApps(a.ctx)
}

// UninstallStoreApp uninstalls a Microsoft Store AppX package.
func (a *App) UninstallStoreApp(packageFullName, displayName string) (*UpgradeResult, error) {
	return RemoveStoreApp(a.ctx, packageFullName, displayName)
}
