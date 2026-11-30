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
	ctx context.Context

	mu         sync.Mutex
	scanCancel context.CancelFunc
	scanning   bool
	lastResult *ScanResult
}

// NewApp creates a new App application struct.
func NewApp() *App {
	return &App{}
}

// startup is called when the app starts.
func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
}

// GetDrives returns all available local/removable/network drives on Windows.
func (a *App) GetDrives() ([]DriveInfo, error) {
	return listWindowsDrives()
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

// TrashFiles safely moves the selected files to the Windows Recycle Bin.
func (a *App) TrashFiles(paths []string) (*CleanResult, error) {
	return CleanJunkItems(CleanRequest{
		Paths:            paths,
		SendToRecycleBin: true,
	}), nil
}

// CheckSoftware lists outdated and very obsolete installed software via winget.
func (a *App) CheckSoftware() (*SoftwareScanResult, error) {
	return CheckSoftwareUpdates(a.ctx)
}

// UpgradeSoftware updates a single software package by its winget ID.
func (a *App) UpgradeSoftware(id string) (*UpgradeResult, error) {
	return UpgradeSoftwareByID(a.ctx, id)
}

// UpgradeAllSoftware updates all upgradable software packages via winget.
func (a *App) UpgradeAllSoftware() (*UpgradeResult, error) {
	return UpgradeAllSoftwarePackages(a.ctx)
}

// CheckDrivers audits installed Windows drivers and flags outdated/obsolete ones by age.
func (a *App) CheckDrivers() (*DriverScanResult, error) {
	return CheckInstalledDrivers(a.ctx)
}

// CheckWindowsDriverUpdates queries Windows Update for official pending driver updates.
func (a *App) CheckWindowsDriverUpdates() (*DriverUpdateCheckResult, error) {
	return CheckWindowsDriverUpdates(a.ctx)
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
	return InstallDriverUpdatesByIDs(a.ctx, updateIDs, label)
}

// GetHardware collects complete hardware specifications for the local PC.
func (a *App) GetHardware() (*SystemHardwareReport, error) {
	return GetSystemHardware(a.ctx)
}

// OpenURL opens an official manufacturer support URL in the default browser.
func (a *App) OpenURL(rawURL string) error {
	return OpenURLInBrowser(rawURL)
}

// InstallManufacturerUpdater installs or updates an official OEM driver assistant via winget.
func (a *App) InstallManufacturerUpdater(wingetID string) (*UpgradeResult, error) {
	return InstallOfficialVendorTool(a.ctx, wingetID)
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

// GetProcesses returns live top running processes and CPU/RAM usage.
func (a *App) GetProcesses() (*ProcessListResult, error) {
	return GetLiveProcesses(a.ctx)
}

// KillProcess terminates a running process by PID.
func (a *App) KillProcess(pid int) (*UpgradeResult, error) {
	return KillProcessByPID(a.ctx, pid)
}
