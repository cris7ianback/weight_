//go:build windows

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

// AppVersion is the current semantic version of Weight.
const AppVersion = "1.4.0"

// DependencyStatus represents the installation state of a required or optional runtime/tool.
type DependencyStatus struct {
	ID             string `json:"id"`
	Name           string `json:"name"`
	Description    string `json:"description"`
	RequiredFor    string `json:"requiredFor"`
	Installed      bool   `json:"installed"`
	Version        string `json:"version"`
	Status         string `json:"status"` // "ok" | "missing" | "optional"
	CanAutoInstall bool   `json:"canAutoInstall"`
	ActionLabel    string `json:"actionLabel"`
	OfficialURL    string `json:"officialUrl"`
}

// SystemDiagnostics summarizes system readiness, missing libraries, admin mode, and Explorer integration.
type SystemDiagnostics struct {
	AppVersion          string             `json:"appVersion"`
	IsAdmin             bool               `json:"isAdmin"`
	ExplorerMenuEnabled bool               `json:"explorerMenuEnabled"`
	MissingCritical     int                `json:"missingCritical"`
	MissingOptional     int                `json:"missingOptional"`
	AllCoreReady        bool               `json:"allCoreReady"`
	Items               []DependencyStatus `json:"items"`
}

// AppUpdateInfo holds GitHub Release update status for Weight itself.
type AppUpdateInfo struct {
	CurrentVersion  string `json:"currentVersion"`
	LatestVersion   string `json:"latestVersion"`
	UpdateAvailable bool   `json:"updateAvailable"`
	ReleaseURL      string `json:"releaseUrl"`
	InstallerURL    string `json:"installerUrl"`
	PortableURL     string `json:"portableUrl"`
	PublishedAt     string `json:"publishedAt"`
}

// resolveWingetPath locates winget.exe in PATH or in the standard WindowsApps user directory.
func resolveWingetPath() string {
	if p, err := exec.LookPath("winget"); err == nil && p != "" {
		return p
	}
	localAppData := os.Getenv("LOCALAPPDATA")
	if localAppData != "" {
		candidate := filepath.Join(localAppData, "Microsoft", "WindowsApps", "winget.exe")
		if st, err := os.Stat(candidate); err == nil && !st.IsDir() {
			return candidate
		}
	}
	return ""
}

// isProcessElevated checks if Weight is currently running with Administrator privileges.
func isProcessElevated() bool {
	return windows.GetCurrentProcessToken().IsElevated()
}

// isExplorerMenuRegistered checks if Weight's folder context menu exists in HKCU.
func isExplorerMenuRegistered() bool {
	k, err := registry.OpenKey(registry.CURRENT_USER, `Software\Classes\Directory\shell\Weight\command`, registry.QUERY_VALUE)
	if err != nil {
		return false
	}
	defer k.Close()
	val, _, err := k.GetStringValue("")
	return err == nil && strings.TrimSpace(val) != ""
}

func detectWebView2Version() string {
	paths := []struct {
		root registry.Key
		path string
	}{
		{registry.LOCAL_MACHINE, `SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`},
		{registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`},
		{registry.CURRENT_USER, `Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`},
	}
	for _, p := range paths {
		k, err := registry.OpenKey(p.root, p.path, registry.QUERY_VALUE)
		if err != nil {
			continue
		}
		pv, _, err := k.GetStringValue("pv")
		_ = k.Close()
		if err == nil && pv != "" && pv != "0.0.0.0" {
			return pv
		}
	}
	return ""
}

func detectVCRedistX64() (bool, string) {
	regPaths := []string{
		`SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64`,
		`SOFTWARE\WOW6432Node\Microsoft\VisualStudio\14.0\VC\Runtimes\x64`,
	}
	for _, rp := range regPaths {
		k, err := registry.OpenKey(registry.LOCAL_MACHINE, rp, registry.QUERY_VALUE)
		if err != nil {
			continue
		}
		inst, _, errInst := k.GetIntegerValue("Installed")
		maj, _, _ := k.GetIntegerValue("Major")
		min, _, _ := k.GetIntegerValue("Minor")
		bld, _, _ := k.GetIntegerValue("Bld")
		verStr, _, _ := k.GetStringValue("Version")
		_ = k.Close()
		if errInst == nil && inst == 1 {
			if verStr != "" {
				return true, strings.TrimPrefix(verStr, "v")
			}
			return true, fmt.Sprintf("%d.%d.%d", maj, min, bld)
		}
	}
	return false, ""
}

func detectDotNetDesktopRuntime() (bool, string) {
	dirs := []string{
		`C:\Program Files\dotnet\shared\Microsoft.WindowsDesktop.App`,
		`C:\Program Files\dotnet\shared\Microsoft.NETCore.App`,
	}
	var versions []string
	for _, d := range dirs {
		entries, err := os.ReadDir(d)
		if err != nil {
			continue
		}
		for _, e := range entries {
			if e.IsDir() {
				versions = append(versions, e.Name())
			}
		}
		if len(versions) > 0 {
			break
		}
	}
	if len(versions) == 0 {
		return false, ""
	}
	sort.Strings(versions)
	return true, versions[len(versions)-1]
}

// CheckSystemDependencies inspects essential and recommended Windows tools & runtime libraries.
func CheckSystemDependencies(ctx context.Context) (*SystemDiagnostics, error) {
	var items []DependencyStatus
	missingCritical := 0
	missingOptional := 0

	// 1. Winget (Windows Package Manager)
	wingetPath := resolveWingetPath()
	wingetVer := ""
	if wingetPath != "" {
		wCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
		cmd := hiddenCmd(wCtx, wingetPath, "--version")
		var out bytes.Buffer
		cmd.Stdout = &out
		if err := cmd.Run(); err == nil {
			wingetVer = strings.TrimPrefix(strings.TrimSpace(out.String()), "v")
		}
		cancel()
		if wingetVer == "" {
			wingetVer = "Instalado"
		}
	}
	if wingetPath != "" {
		items = append(items, DependencyStatus{
			ID:          "winget",
			Name:        "Windows Package Manager (winget)",
			Description: "Motor oficial de Microsoft para buscar e instalar actualizaciones de programas.",
			RequiredFor: "Pestaña Actualizaciones y asistentes de fabricantes",
			Installed:   true,
			Version:     wingetVer,
			Status:      "ok",
			OfficialURL: "https://aka.ms/getwinget",
		})
	} else {
		missingCritical++
		items = append(items, DependencyStatus{
			ID:             "winget",
			Name:           "Windows Package Manager (winget)",
			Description:    "Falta instalar winget (App Installer). Sin él no se pueden buscar ni instalar actualizaciones de software automáticamente.",
			RequiredFor:    "Pestaña Actualizaciones y asistentes de fabricantes",
			Installed:      false,
			Status:         "missing",
			CanAutoInstall: true,
			ActionLabel:    "Instalar winget",
			OfficialURL:    "https://aka.ms/getwinget",
		})
	}

	// 2. Microsoft Edge WebView2 Runtime
	wv2Ver := detectWebView2Version()
	if wv2Ver != "" {
		items = append(items, DependencyStatus{
			ID:          "webview2",
			Name:        "Microsoft Edge WebView2 Runtime",
			Description: "Motor gráfico ligero del sistema utilizado por la interfaz nativa de Weight.",
			RequiredFor: "Interfaz gráfica de Weight",
			Installed:   true,
			Version:     wv2Ver,
			Status:      "ok",
			OfficialURL: "https://developer.microsoft.com/es-es/microsoft-edge/webview2/",
		})
	} else {
		missingCritical++
		items = append(items, DependencyStatus{
			ID:             "webview2",
			Name:           "Microsoft Edge WebView2 Runtime",
			Description:    "No se detectó el runtime Evergreen compartido de WebView2 en el registro.",
			RequiredFor:    "Interfaz gráfica de Weight y apps modernas",
			Installed:      false,
			Status:         "missing",
			CanAutoInstall: true,
			ActionLabel:    "Reparar WebView2",
			OfficialURL:    "https://go.microsoft.com/fwlink/p/?LinkId=2124703",
		})
	}

	// 3. Microsoft Visual C++ 2015-2022 Redistributable (x64)
	vcOk, vcVer := detectVCRedistX64()
	if vcOk {
		items = append(items, DependencyStatus{
			ID:          "vcredist",
			Name:        "Visual C++ Redistributable 2015–2022 (x64)",
			Description: "Librerías base de C/C++ requeridas por la mayoría de programas, juegos e instaladores en Windows.",
			RequiredFor: "Compatibilidad general de programas y drivers",
			Installed:   true,
			Version:     vcVer,
			Status:      "ok",
			OfficialURL: "https://aka.ms/vs/17/release/vc_redist.x64.exe",
		})
	} else {
		missingCritical++
		items = append(items, DependencyStatus{
			ID:             "vcredist",
			Name:           "Visual C++ Redistributable 2015–2022 (x64)",
			Description:    "Librería esencial ausente (causa errores como falta VCRUNTIME140.dll o MSVCP140.dll).",
			RequiredFor:    "Ejecución de apps, juegos y herramientas OEM",
			Installed:      false,
			Status:         "missing",
			CanAutoInstall: true,
			ActionLabel:    "Instalar VC++ x64",
			OfficialURL:    "https://aka.ms/vs/17/release/vc_redist.x64.exe",
		})
	}

	// 4. .NET Desktop Runtime
	dnOk, dnVer := detectDotNetDesktopRuntime()
	if dnOk {
		items = append(items, DependencyStatus{
			ID:          "dotnet",
			Name:        "Microsoft .NET Runtime",
			Description: "Plataforma de ejecución utilizada por utilidades de escritorio y paneles de fabricantes.",
			RequiredFor: "Utilidades de escritorio de terceros (opcional)",
			Installed:   true,
			Version:     dnVer,
			Status:      "ok",
			OfficialURL: "https://dotnet.microsoft.com/es-es/download/dotnet/8.0",
		})
	} else {
		missingOptional++
		items = append(items, DependencyStatus{
			ID:             "dotnet",
			Name:           "Microsoft .NET 8 Desktop Runtime",
			Description:    "Librería recomendada para utilidades modernas de Windows y asistentes de hardware.",
			RequiredFor:    "Utilidades de escritorio de terceros (opcional)",
			Installed:      false,
			Status:         "optional",
			CanAutoInstall: true,
			ActionLabel:    "Instalar .NET 8",
			OfficialURL:    "https://dotnet.microsoft.com/es-es/download/dotnet/8.0",
		})
	}

	// 5. PowerShell
	_, psErr := exec.LookPath("powershell.exe")
	if psErr == nil {
		items = append(items, DependencyStatus{
			ID:          "powershell",
			Name:        "Windows PowerShell",
			Description: "Utilizado para consultas de Windows Update (WHQL) y apertura rápida de terminal.",
			RequiredFor: "Actualización de drivers WHQL y terminal integrada",
			Installed:   true,
			Version:     "Integrado",
			Status:      "ok",
		})
	} else {
		missingCritical++
		items = append(items, DependencyStatus{
			ID:          "powershell",
			Name:        "Windows PowerShell",
			Description: "powershell.exe no está en la variable PATH del sistema.",
			RequiredFor: "Actualización de drivers WHQL y terminal integrada",
			Installed:   false,
			Status:      "missing",
		})
	}

	return &SystemDiagnostics{
		AppVersion:          AppVersion,
		IsAdmin:             isProcessElevated(),
		ExplorerMenuEnabled: isExplorerMenuRegistered(),
		MissingCritical:     missingCritical,
		MissingOptional:     missingOptional,
		AllCoreReady:        missingCritical == 0,
		Items:               items,
	}, nil
}

func downloadToTempFile(ctx context.Context, rawURL, fileName string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "Weight-Desktop/"+AppVersion)

	client := &http.Client{Timeout: 4 * time.Minute}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("HTTP %d al descargar %s", resp.StatusCode, fileName)
	}

	dest := filepath.Join(os.TempDir(), fileName)
	f, err := os.Create(dest)
	if err != nil {
		return "", err
	}
	if _, err := io.Copy(f, resp.Body); err != nil {
		_ = f.Close()
		return "", err
	}
	_ = f.Close()
	return dest, nil
}

// InstallSystemDependency automatically downloads and installs a missing runtime or tool.
func InstallSystemDependency(ctx context.Context, depID string) (*UpgradeResult, error) {
	runCtx, cancel := context.WithTimeout(ctx, 6*time.Minute)
	defer cancel()

	switch depID {
	case "winget":
		// Download official Microsoft Desktop App Installer bundle from aka.ms/getwinget
		bundlePath, err := downloadToTempFile(runCtx, "https://aka.ms/getwinget", "Microsoft.DesktopAppInstaller.msixbundle")
		if err == nil {
			cmd := hiddenCmd(runCtx, "powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
				fmt.Sprintf("Add-AppxPackage -Path '%s'", strings.ReplaceAll(bundlePath, "'", "''")))
			var out bytes.Buffer
			cmd.Stdout = &out
			cmd.Stderr = &out
			errRun := cmd.Run()
			_ = os.Remove(bundlePath)
			if errRun == nil && resolveWingetPath() != "" {
				return &UpgradeResult{
					Success: true,
					Message: "winget se instaló correctamente y ya está listo para usarse.",
				}, nil
			}
		}
		// Fallback: open Microsoft Store directly on App Installer page
		_ = OpenURLInBrowser("ms-windows-store://pdp/?ProductId=9NBLGGH4NNS1")
		return &UpgradeResult{
			Success: false,
			Message: "Se abrió Microsoft Store en 'Instalador de aplicación'. Haz clic en Obtener/Actualizar allí para activar winget.",
		}, nil

	case "vcredist":
		if wg := resolveWingetPath(); wg != "" {
			cmd := hiddenCmd(runCtx, wg, "install", "--id", "Microsoft.VCRedist.2015+.x64", "--exact",
				"--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity", "--silent")
			if err := cmd.Run(); err == nil {
				return &UpgradeResult{
					Success: true,
					Message: "Visual C++ Redistributable 2015–2022 (x64) instalado correctamente.",
				}, nil
			}
		}
		exePath, err := downloadToTempFile(runCtx, "https://aka.ms/vs/17/release/vc_redist.x64.exe", "vc_redist.x64.exe")
		if err != nil {
			return &UpgradeResult{Success: false, Message: "No se pudo descargar VC++ Redistributable: " + err.Error()}, nil
		}
		defer os.Remove(exePath)
		cmd := exec.CommandContext(runCtx, exePath, "/install", "/passive", "/norestart")
		if err := cmd.Run(); err != nil {
			return &UpgradeResult{Success: false, Message: "Instalación cancelada o con error: " + err.Error()}, nil
		}
		return &UpgradeResult{
			Success: true,
			Message: "Visual C++ Redistributable 2015–2022 (x64) instalado correctamente.",
		}, nil

	case "webview2":
		exePath, err := downloadToTempFile(runCtx, "https://go.microsoft.com/fwlink/p/?LinkId=2124703", "MicrosoftEdgeWebview2Setup.exe")
		if err != nil {
			return &UpgradeResult{Success: false, Message: "No se pudo descargar WebView2: " + err.Error()}, nil
		}
		defer os.Remove(exePath)
		cmd := exec.CommandContext(runCtx, exePath, "/silent", "/install")
		if err := cmd.Run(); err != nil {
			return &UpgradeResult{Success: false, Message: "No se pudo completar la reparación de WebView2: " + err.Error()}, nil
		}
		return &UpgradeResult{
			Success: true,
			Message: "Microsoft Edge WebView2 Runtime actualizado/reparado.",
		}, nil

	case "dotnet":
		if wg := resolveWingetPath(); wg != "" {
			cmd := hiddenCmd(runCtx, wg, "install", "--id", "Microsoft.DotNet.DesktopRuntime.8", "--exact",
				"--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity", "--silent")
			if err := cmd.Run(); err == nil {
				return &UpgradeResult{
					Success: true,
					Message: ".NET 8 Desktop Runtime instalado correctamente.",
				}, nil
			}
		}
		_ = OpenURLInBrowser("https://dotnet.microsoft.com/es-es/download/dotnet/8.0")
		return &UpgradeResult{
			Success: false,
			Message: "Instala primero winget o descarga el instalador oficial de .NET 8 en la página abierta.",
		}, nil

	default:
		return &UpgradeResult{Success: false, Message: "Componente desconocido: " + depID}, nil
	}
}

// SetExplorerContextMenu registers or removes "Analizar con Weight" in HKCU (no UAC needed).
func SetExplorerContextMenu(enable bool) (*UpgradeResult, error) {
	dirKeyPath := `Software\Classes\Directory\shell\Weight`
	bgKeyPath := `Software\Classes\Directory\Background\shell\Weight`

	if !enable {
		_ = registry.DeleteKey(registry.CURRENT_USER, dirKeyPath+`\command`)
		_ = registry.DeleteKey(registry.CURRENT_USER, dirKeyPath)
		_ = registry.DeleteKey(registry.CURRENT_USER, bgKeyPath+`\command`)
		_ = registry.DeleteKey(registry.CURRENT_USER, bgKeyPath)
		return &UpgradeResult{
			Success: true,
			Message: "Opción 'Analizar con Weight' quitada del menú contextual de Windows.",
		}, nil
	}

	exePath, err := os.Executable()
	if err != nil {
		return &UpgradeResult{Success: false, Message: "No se pudo obtener la ruta del ejecutable: " + err.Error()}, nil
	}
	exePath, _ = filepath.Abs(exePath)

	registerTarget := func(baseKey, label string) error {
		k, _, err := registry.CreateKey(registry.CURRENT_USER, baseKey, registry.SET_VALUE)
		if err != nil {
			return err
		}
		_ = k.SetStringValue("", label)
		_ = k.SetStringValue("Icon", fmt.Sprintf(`"%s",0`, exePath))
		_ = k.Close()

		cmdKey, _, err := registry.CreateKey(registry.CURRENT_USER, baseKey+`\command`, registry.SET_VALUE)
		if err != nil {
			return err
		}
		err = cmdKey.SetStringValue("", fmt.Sprintf(`"%s" "%%V"`, exePath))
		_ = cmdKey.Close()
		return err
	}

	if err := registerTarget(dirKeyPath, "Analizar espacio con Weight"); err != nil {
		return &UpgradeResult{Success: false, Message: "Error registrando menú contextual: " + err.Error()}, nil
	}
	_ = registerTarget(bgKeyPath, "Analizar esta carpeta con Weight")

	return &UpgradeResult{
		Success: true,
		Message: "¡Listo! Ahora puedes hacer clic derecho en cualquier carpeta en Windows y elegir 'Analizar espacio con Weight'.",
	}, nil
}

// RelaunchAsAdmin restarts Weight requesting Windows UAC Administrator elevation.
func RelaunchAsAdmin() (*UpgradeResult, error) {
	exePath, err := os.Executable()
	if err != nil {
		return &UpgradeResult{Success: false, Message: err.Error()}, nil
	}
	verbPtr, _ := windows.UTF16PtrFromString("runas")
	exePtr, _ := windows.UTF16PtrFromString(exePath)
	cwd, _ := os.Getwd()
	cwdPtr, _ := windows.UTF16PtrFromString(cwd)

	err = windows.ShellExecute(0, verbPtr, exePtr, nil, cwdPtr, windows.SW_SHOWNORMAL)
	if err != nil {
		return &UpgradeResult{
			Success: false,
			Message: "Elevación cancelada o denegada por el usuario.",
		}, nil
	}
	go func() {
		time.Sleep(350 * time.Millisecond)
		os.Exit(0)
	}()
	return &UpgradeResult{
		Success: true,
		Message: "Reiniciando Weight con permisos de Administrador...",
	}, nil
}

func isNewerSemanticVersion(currentVer, latestTag string) bool {
	cur := parseVersionParts(strings.TrimPrefix(strings.ToLower(currentVer), "v"))
	lat := parseVersionParts(strings.TrimPrefix(strings.ToLower(latestTag), "v"))
	maxLen := len(cur)
	if len(lat) > maxLen {
		maxLen = len(lat)
	}
	for i := 0; i < maxLen; i++ {
		c := 0
		if i < len(cur) {
			c = cur[i]
		}
		l := 0
		if i < len(lat) {
			l = lat[i]
		}
		if l > c {
			return true
		}
		if l < c {
			return false
		}
	}
	return false
}

// CheckAppUpdate checks GitHub Releases for a newer Windows version of Weight (tags starting with "v").
func CheckAppUpdate(ctx context.Context) (*AppUpdateInfo, error) {
	info := &AppUpdateInfo{
		CurrentVersion: "v" + AppVersion,
		LatestVersion:  "v" + AppVersion,
		ReleaseURL:     "https://github.com/cris7ianback/weight_/releases",
	}

	reqCtx, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, "https://api.github.com/repos/cris7ianback/weight_/releases?per_page=15", nil)
	if err != nil {
		return info, nil
	}
	req.Header.Set("User-Agent", "Weight-Desktop/"+AppVersion)
	req.Header.Set("Accept", "application/vnd.github+json")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return info, nil
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return info, nil
	}

	var releases []struct {
		TagName     string `json:"tag_name"`
		HTMLURL     string `json:"html_url"`
		PublishedAt string `json:"published_at"`
		Draft       bool   `json:"draft"`
		Prerelease  bool   `json:"prerelease"`
		Assets      []struct {
			Name               string `json:"name"`
			BrowserDownloadURL string `json:"browser_download_url"`
		} `json:"assets"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&releases); err != nil {
		return info, nil
	}

	for _, rel := range releases {
		if rel.Draft || rel.Prerelease {
			continue
		}
		// Only match Windows desktop releases (e.g. "v1.4.0"), ignore "android-v*"
		if !strings.HasPrefix(rel.TagName, "v") {
			continue
		}

		info.LatestVersion = rel.TagName
		info.UpdateAvailable = isNewerSemanticVersion(AppVersion, rel.TagName)
		if rel.HTMLURL != "" {
			info.ReleaseURL = rel.HTMLURL
		}
		info.PublishedAt = rel.PublishedAt

		for _, a := range rel.Assets {
			lower := strings.ToLower(a.Name)
			if strings.Contains(lower, "installer") && strings.HasSuffix(lower, ".exe") {
				info.InstallerURL = a.BrowserDownloadURL
			} else if lower == "weight.exe" {
				info.PortableURL = a.BrowserDownloadURL
			}
		}
		break
	}

	return info, nil
}

// InstallAppUpdate downloads and applies the latest Weight update silently in-place and relaunches Weight.
func InstallAppUpdate(ctx context.Context, installerURL, portableURL, releaseURL string) (*UpgradeResult, error) {
	runCtx, cancel := context.WithTimeout(ctx, 4*time.Minute)
	defer cancel()

	exePath, _ := os.Executable()
	exePath, _ = filepath.Abs(exePath)
	inProgramFiles := strings.Contains(strings.ToLower(exePath), `\program files`)

	// Case 1: Portable in-place silent binary swap & automatic relaunch (zero external installer wizard!)
	if !inProgramFiles && strings.TrimSpace(portableURL) != "" && exePath != "" {
		newBinPath, err := downloadToTempFile(runCtx, portableURL, "weight_portable_update.exe")
		if err == nil {
			swapScript := filepath.Join(os.TempDir(), "weight_self_swap.ps1")
			psBody := fmt.Sprintf(`
Start-Sleep -Milliseconds 650
for ($i = 0; $i -lt 15; $i++) {
    try {
        Copy-Item -LiteralPath '%s' -Destination '%s' -Force -ErrorAction Stop
        Remove-Item -LiteralPath '%s' -Force -ErrorAction SilentlyContinue
        Start-Process -FilePath '%s'
        exit 0
    } catch {
        Start-Sleep -Milliseconds 350
    }
}
`, strings.ReplaceAll(newBinPath, "'", "''"), strings.ReplaceAll(exePath, "'", "''"), strings.ReplaceAll(newBinPath, "'", "''"), strings.ReplaceAll(exePath, "'", "''"))
			_ = writeUTF8BOMFile(swapScript, psBody)
			if err := hiddenCmd(context.Background(), "powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", swapScript).Start(); err == nil {
				go func() {
					time.Sleep(350 * time.Millisecond)
					os.Exit(0)
				}()
				return &UpgradeResult{
					Success: true,
					Message: "Actualización descargada. Reiniciando Weight con la nueva versión...",
				}, nil
			}
		}
	}

	// Case 2: Silent NSIS installer (/S) + automatic relaunch
	if strings.TrimSpace(installerURL) != "" {
		installerPath, err := downloadToTempFile(runCtx, installerURL, "weight-update-installer.exe")
		if err != nil {
			return &UpgradeResult{
				Success: false,
				Message: "No se pudo descargar el actualizador: " + err.Error(),
			}, nil
		}
		updScript := filepath.Join(os.TempDir(), "weight_nsis_silent.ps1")
		psBody := fmt.Sprintf(`
Start-Sleep -Milliseconds 500
Start-Process -FilePath '%s' -Verb RunAs -ArgumentList '/S' -Wait
Remove-Item -LiteralPath '%s' -Force -ErrorAction SilentlyContinue
if (Test-Path -LiteralPath '%s') { Start-Process -FilePath '%s' }
`, strings.ReplaceAll(installerPath, "'", "''"), strings.ReplaceAll(installerPath, "'", "''"), strings.ReplaceAll(exePath, "'", "''"), strings.ReplaceAll(exePath, "'", "''"))
		_ = writeUTF8BOMFile(updScript, psBody)
		if err := hiddenCmd(context.Background(), "powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", updScript).Start(); err != nil {
			return &UpgradeResult{Success: false, Message: "No se pudo aplicar el actualizador: " + err.Error()}, nil
		}
		go func() {
			time.Sleep(350 * time.Millisecond)
			os.Exit(0)
		}()
		return &UpgradeResult{
			Success: true,
			Message: "Aplicando actualización silenciosa y reiniciando Weight...",
		}, nil
	}

	target := releaseURL
	if target == "" {
		target = "https://github.com/cris7ianback/weight_/releases/latest"
	}
	_ = OpenURLInBrowser(target)
	return &UpgradeResult{
		Success: true,
		Message: "Se abrió la página oficial de la nueva versión.",
	}, nil
}
