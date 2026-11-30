//go:build windows

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// SoftwareUpdate represents an installed program that has a newer version available via winget.
type SoftwareUpdate struct {
	Name        string `json:"name"`
	ID          string `json:"id"`
	CurrentVer  string `json:"currentVer"`
	AvailableVer string `json:"availableVer"`
	Source      string `json:"source"`
	Status      string `json:"status"` // "obsolete" | "outdated"
	StatusLabel string `json:"statusLabel"`
}

// SoftwareScanResult holds the result of checking installed software via winget.
type SoftwareScanResult struct {
	WingetAvailable   bool             `json:"wingetAvailable"`
	TotalOutdated     int              `json:"totalOutdated"`
	VeryObsoleteCount int              `json:"veryObsoleteCount"`
	ElapsedMs         int64            `json:"elapsedMs"`
	Error             string           `json:"error"`
	Items             []SoftwareUpdate `json:"items"`
}

// UpgradeResult reports the outcome of upgrading one or all software packages.
type UpgradeResult struct {
	Success bool   `json:"success"`
	Message string `json:"message"`
}

// DriverInfo represents an installed signed Windows hardware driver and its update/age status.
type DriverInfo struct {
	DeviceName      string `json:"deviceName"`
	DeviceClass     string `json:"deviceClass"`
	ClassLabel      string `json:"classLabel"`
	Manufacturer    string `json:"manufacturer"`
	Version         string `json:"version"`
	Date            string `json:"date"`
	AgeDays         int    `json:"ageDays"`
	AgeLabel        string `json:"ageLabel"`
	Status          string `json:"status"` // "obsolete" | "aging" | "ok"
	StatusLabel     string `json:"statusLabel"`
	IsKeyDevice     bool   `json:"isKeyDevice"`
	VendorURL       string `json:"vendorUrl"`
	VendorLabel     string `json:"vendorLabel"`
	UpdateAvailable bool   `json:"updateAvailable"`
	UpdateID        string `json:"updateId"`
	UpdateTitle     string `json:"updateTitle"`
	UpdateSize      int64  `json:"updateSize"`
}

// HardwareDriverGroup groups drivers by hardware category (GPU, Network, Audio, etc.).
type HardwareDriverGroup struct {
	ClassID       string       `json:"classId"`
	ClassLabel    string       `json:"classLabel"`
	IsKeyGroup    bool         `json:"isKeyGroup"`
	UpdatesCount  int          `json:"updatesCount"`
	ObsoleteCount int          `json:"obsoleteCount"`
	Drivers       []DriverInfo `json:"drivers"`
}

// DriverScanResult holds the per-hardware driver audit and matched official updates.
type DriverScanResult struct {
	TotalDrivers      int                   `json:"totalDrivers"`
	VeryObsoleteCount int                   `json:"veryObsoleteCount"`
	AgingCount        int                   `json:"agingCount"`
	PendingUpdates    int                   `json:"pendingUpdates"`
	ElapsedMs         int64                 `json:"elapsedMs"`
	Items             []DriverInfo          `json:"items"`
	Groups            []HardwareDriverGroup `json:"groups"`
	UnmatchedUpdates  []WindowsUpdateDriver `json:"unmatchedUpdates"`
}

// WindowsUpdateDriver represents a pending official driver update reported by Windows Update.
type WindowsUpdateDriver struct {
	UpdateID    string `json:"updateId"`
	Title       string `json:"title"`
	Description string `json:"description"`
	DriverClass string `json:"driverClass"`
	DriverModel string `json:"driverModel"`
	SizeBytes   int64  `json:"sizeBytes"`
}

// DriverUpdateCheckResult holds the result of querying Windows Update for drivers.
type DriverUpdateCheckResult struct {
	AvailableCount int                   `json:"availableCount"`
	ElapsedMs      int64                 `json:"elapsedMs"`
	Error          string                `json:"error"`
	Updates        []WindowsUpdateDriver `json:"updates"`
}

func hiddenCmd(ctx context.Context, name string, args ...string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	return cmd
}

var numPartRe = regexp.MustCompile(`\d+`)

func parseVersionParts(v string) []int {
	matches := numPartRe.FindAllString(v, 4)
	parts := make([]int, 0, len(matches))
	for _, m := range matches {
		if n, err := strconv.Atoi(m); err == nil {
			parts = append(parts, n)
		}
	}
	return parts
}

// classifySoftwareObsolescence determines if a version gap indicates very outdated software.
func classifySoftwareObsolescence(currentVer, availVer string) (string, string) {
	cur := parseVersionParts(currentVer)
	avail := parseVersionParts(availVer)

	if len(cur) == 0 || len(avail) == 0 {
		return "outdated", "Actualizable"
	}

	// Major version behind (e.g. 1.x -> 2.x, or 120.x -> 130.x)
	if avail[0] > cur[0] {
		return "obsolete", "Muy obsoleto"
	}
	// Same major, but >= 5 minor versions behind
	if len(cur) >= 2 && len(avail) >= 2 && avail[0] == cur[0] && (avail[1]-cur[1]) >= 5 {
		return "obsolete", "Muy obsoleto"
	}

	return "outdated", "Actualizable"
}

// parseWingetUpgradeOutput parses `winget upgrade` tabular output cleanly across locales.
func parseWingetUpgradeOutput(raw string) []SoftwareUpdate {
	// Normalize carriage returns (winget emits spinner lines separated by \r)
	lines := strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n")

	sepIdx := -1
	for i, line := range lines {
		// Take the last segment if \r spinner preceded the line
		if idx := strings.LastIndex(line, "\r"); idx >= 0 {
			line = line[idx+1:]
		}
		trimmed := strings.TrimSpace(line)
		if len(trimmed) >= 20 && strings.Trim(trimmed, "-") == "" {
			sepIdx = i
			break
		}
	}

	if sepIdx <= 0 {
		return nil
	}

	var items []SoftwareUpdate
	multiSpace := regexp.MustCompile(`\s{2,}`)

	for i := sepIdx + 1; i < len(lines); i++ {
		line := lines[i]
		if idx := strings.LastIndex(line, "\r"); idx >= 0 {
			line = line[idx+1:]
		}
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		// Footer summary line (e.g., "5 upgrades available." or "5 actualizaciones disponibles.")
		if !strings.Contains(trimmed, "  ") {
			break
		}

		cols := multiSpace.Split(trimmed, -1)
		if len(cols) < 4 {
			continue
		}

		name := strings.TrimSpace(cols[0])
		id := strings.TrimSpace(cols[1])
		curVer := strings.TrimSpace(cols[2])
		availVer := strings.TrimSpace(cols[3])
		source := "winget"
		if len(cols) >= 5 {
			source = strings.TrimSpace(cols[4])
		}

		if id == "" || availVer == "" {
			continue
		}

		// Clean leading "< " that winget uses for approximate versions
		cleanCur := strings.TrimPrefix(curVer, "< ")
		status, label := classifySoftwareObsolescence(cleanCur, availVer)

		items = append(items, SoftwareUpdate{
			Name:         name,
			ID:           id,
			CurrentVer:   curVer,
			AvailableVer: availVer,
			Source:       source,
			Status:       status,
			StatusLabel:  label,
		})
	}

	// Sort: "obsolete" first, then alphabetically by name
	sort.Slice(items, func(i, j int) bool {
		if items[i].Status != items[j].Status {
			return items[i].Status == "obsolete"
		}
		return strings.ToLower(items[i].Name) < strings.ToLower(items[j].Name)
	})

	return items
}

// CheckSoftwareUpdates queries winget for upgradable software.
func CheckSoftwareUpdates(ctx context.Context) (*SoftwareScanResult, error) {
	start := time.Now()

	if _, err := exec.LookPath("winget"); err != nil {
		return &SoftwareScanResult{
			WingetAvailable: false,
			ElapsedMs:       time.Since(start).Milliseconds(),
			Error:           "winget no está instalado en este equipo.",
			Items:           []SoftwareUpdate{},
		}, nil
	}

	runCtx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()

	cmd := hiddenCmd(runCtx, "winget", "upgrade", "--accept-source-agreements", "--disable-interactivity")
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &out
	_ = cmd.Run()

	items := parseWingetUpgradeOutput(out.String())
	veryObs := 0
	for _, it := range items {
		if it.Status == "obsolete" {
			veryObs++
		}
	}

	return &SoftwareScanResult{
		WingetAvailable:   true,
		TotalOutdated:     len(items),
		VeryObsoleteCount: veryObs,
		ElapsedMs:         time.Since(start).Milliseconds(),
		Items:             items,
	}, nil
}

// UpgradeSoftwareByID upgrades a single software package using winget.
func UpgradeSoftwareByID(ctx context.Context, id string) (*UpgradeResult, error) {
	if strings.TrimSpace(id) == "" {
		return nil, errors.New("ID de paquete vacío")
	}

	runCtx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()

	cmd := hiddenCmd(runCtx, "winget", "upgrade",
		"--id", id,
		"--exact",
		"--accept-package-agreements",
		"--accept-source-agreements",
		"--disable-interactivity",
	)
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &out
	err := cmd.Run()
	if err != nil {
		msg := strings.TrimSpace(out.String())
		if len(msg) > 220 {
			msg = msg[len(msg)-220:]
		}
		if msg == "" {
			msg = err.Error()
		}
		return &UpgradeResult{
			Success: false,
			Message: "No se pudo actualizar: " + msg,
		}, nil
	}

	return &UpgradeResult{
		Success: true,
		Message: "Actualizado correctamente.",
	}, nil
}

// UpgradeAllSoftwarePackages upgrades all upgradable packages via winget.
func UpgradeAllSoftwarePackages(ctx context.Context) (*UpgradeResult, error) {
	runCtx, cancel := context.WithTimeout(ctx, 15*time.Minute)
	defer cancel()

	cmd := hiddenCmd(runCtx, "winget", "upgrade",
		"--all",
		"--accept-package-agreements",
		"--accept-source-agreements",
		"--disable-interactivity",
	)
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &out
	err := cmd.Run()
	if err != nil {
		return &UpgradeResult{
			Success: false,
			Message: "Algunas actualizaciones requieren confirmación o no pudieron completarse.",
		}, nil
	}
	return &UpgradeResult{
		Success: true,
		Message: "Software actualizado correctamente.",
	}, nil
}

// InstallOfficialVendorTool downloads and installs (or updates) an official OEM driver utility via winget.
func InstallOfficialVendorTool(ctx context.Context, wingetID string) (*UpgradeResult, error) {
	if strings.TrimSpace(wingetID) == "" {
		return nil, errors.New("paquete no disponible")
	}

	runCtx, cancel := context.WithTimeout(ctx, 8*time.Minute)
	defer cancel()

	cmd := hiddenCmd(runCtx, "winget", "install",
		"--id", wingetID,
		"--exact",
		"--accept-package-agreements",
		"--accept-source-agreements",
		"--disable-interactivity",
	)
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &out
	err := cmd.Run()
	outStr := out.String()
	if err != nil {
		// If already installed, try upgrading it
		lower := strings.ToLower(outStr)
		if strings.Contains(lower, "already installed") || strings.Contains(lower, "ya instalado") || strings.Contains(lower, "no available upgrade") {
			return &UpgradeResult{
				Success: true,
				Message: "La herramienta oficial del fabricante ya está instalada y actualizada en tu equipo.",
			}, nil
		}
		return &UpgradeResult{
			Success: false,
			Message: "No se pudo instalar automáticamente. Puedes abrir el portal oficial del fabricante.",
		}, nil
	}

	return &UpgradeResult{
		Success: true,
		Message: "Herramienta oficial del fabricante instalada correctamente. Ábrela desde el menú Inicio para aplicar los drivers.",
	}, nil
}

type rawDriverRow struct {
	DeviceName   string `json:"DeviceName"`
	DeviceClass  string `json:"DeviceClass"`
	Manufacturer string `json:"Manufacturer"`
	DriverVersion string `json:"DriverVersion"`
	DriverDate   string `json:"DriverDate"`
}

func translateDriverClass(cls string) (string, bool) {
	switch strings.ToLower(cls) {
	case "display":
		return "Gráficos", true
	case "net":
		return "Red", true
	case "media":
		return "Audio y video", true
	case "bluetooth":
		return "Bluetooth", true
	case "diskdrive", "scsiadapter", "hdc":
		return "Almacenamiento", true
	case "usb":
		return "USB", true
	case "camera", "image":
		return "Cámara", true
	case "monitor":
		return "Monitor", false
	case "hidclass", "keyboard", "mouse":
		return "Periféricos", false
	case "system":
		return "Sistema", false
	default:
		if cls == "" {
			return "Otro", false
		}
		return cls, false
	}
}

func formatAgeDays(days int) string {
	if days < 30 {
		return fmt.Sprintf("%d días", days)
	}
	months := days / 30
	if months < 12 {
		if months == 1 {
			return "1 mes"
		}
		return fmt.Sprintf("%d meses", months)
	}
	years := float64(days) / 365.25
	return fmt.Sprintf("%.1f años", years)
}

// CheckInstalledDrivers audits signed hardware drivers via CIM/WMI and flags outdated ones.
func CheckInstalledDrivers(ctx context.Context) (*DriverScanResult, error) {
	start := time.Now()

	runCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()

	psScript := `
$ErrorActionPreference = 'SilentlyContinue'
$drivers = Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.DeviceName -and $_.DriverDate } | Select-Object DeviceName, DeviceClass, Manufacturer, DriverVersion, @{Name='DriverDate';Expression={$_.DriverDate.ToString('yyyy-MM-dd')}}
$drivers | ConvertTo-Json -Compress
`
	cmd := hiddenCmd(runCtx, "powershell", "-NoProfile", "-NonInteractive", "-Command", psScript)
	var out bytes.Buffer
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("error consultando drivers: %w", err)
	}

	raw := strings.TrimSpace(out.String())
	if raw == "" {
		return &DriverScanResult{
			ElapsedMs: time.Since(start).Milliseconds(),
			Items:     []DriverInfo{},
		}, nil
	}

	// PowerShell returns an object instead of array if only 1 driver exists
	var rows []rawDriverRow
	if strings.HasPrefix(raw, "[") {
		if err := json.Unmarshal([]byte(raw), &rows); err != nil {
			return nil, err
		}
	} else {
		var single rawDriverRow
		if err := json.Unmarshal([]byte(raw), &single); err == nil {
			rows = append(rows, single)
		}
	}

	now := time.Now()
	seen := make(map[string]bool)
	var items []DriverInfo
	veryObs := 0
	aging := 0

	for _, r := range rows {
		name := strings.TrimSpace(r.DeviceName)
		if name == "" {
			continue
		}
		key := strings.ToLower(name + "|" + r.DriverVersion)
		if seen[key] {
			continue
		}
		seen[key] = true

		// Skip generic inbox Microsoft system/HID drivers dated 2006 (Windows standard placeholder date)
		dt, err := time.Parse("2006-01-02", strings.TrimSpace(r.DriverDate))
		if err != nil {
			continue
		}
		classLabel, isKey := translateDriverClass(r.DeviceClass)
		if dt.Year() == 2006 && strings.Contains(strings.ToLower(r.Manufacturer), "microsoft") && !isKey {
			continue
		}

		ageDays := int(now.Sub(dt).Hours() / 24)
		if ageDays < 0 {
			ageDays = 0
		}

		status := "ok"
		statusLabel := "Al día"
		if ageDays >= 1095 { // >= 3 years
			status = "obsolete"
			statusLabel = "Muy obsoleto"
			veryObs++
		} else if ageDays >= 545 { // >= 1.5 years
			status = "aging"
			statusLabel = "Antiguo"
			aging++
		}

		vendorURL, vendorLabel := resolveManufacturerDriverURL(strings.TrimSpace(r.Manufacturer), name)

		items = append(items, DriverInfo{
			DeviceName:   name,
			DeviceClass:  r.DeviceClass,
			ClassLabel:   classLabel,
			Manufacturer: strings.TrimSpace(r.Manufacturer),
			Version:      strings.TrimSpace(r.DriverVersion),
			Date:         r.DriverDate,
			AgeDays:      ageDays,
			AgeLabel:     formatAgeDays(ageDays),
			Status:       status,
			StatusLabel:  statusLabel,
			IsKeyDevice:  isKey,
			VendorURL:    vendorURL,
			VendorLabel:  vendorLabel,
		})
	}

	// Also query official WHQL pending driver updates in parallel to match them directly to devices
	var pendingUpdates []WindowsUpdateDriver
	if wuRes, wuErr := CheckWindowsDriverUpdates(ctx); wuErr == nil && wuRes != nil {
		pendingUpdates = wuRes.Updates
	}

	matchedUpdateIdx := make(map[int]bool)
	for i := range items {
		dName := strings.ToLower(items[i].DeviceName)
		dClass := strings.ToLower(items[i].DeviceClass)
		dManuf := strings.ToLower(items[i].Manufacturer)

		for uIdx, u := range pendingUpdates {
			if matchedUpdateIdx[uIdx] {
				continue
			}
			uModel := strings.ToLower(strings.TrimSpace(u.DriverModel))
			uTitle := strings.ToLower(u.Title)
			uClass := strings.ToLower(u.DriverClass)

			modelMatch := uModel != "" && (strings.Contains(dName, uModel) || strings.Contains(uModel, dName))
			classAndVendorMatch := uClass != "" && dClass != "" && strings.Contains(uClass, dClass) && dManuf != "" && strings.Contains(uTitle, strings.Fields(dManuf)[0])

			if modelMatch || classAndVendorMatch {
				items[i].UpdateAvailable = true
				items[i].UpdateID = u.UpdateID
				items[i].UpdateTitle = u.Title
				items[i].UpdateSize = u.SizeBytes
				matchedUpdateIdx[uIdx] = true
				break
			}
		}
	}

	var unmatched []WindowsUpdateDriver
	for uIdx, u := range pendingUpdates {
		if !matchedUpdateIdx[uIdx] {
			unmatched = append(unmatched, u)
		}
	}

	// Sort: updates available first, then key hardware, then oldest/most obsolete
	statusRank := func(s string) int {
		switch s {
		case "obsolete":
			return 0
		case "aging":
			return 1
		default:
			return 2
		}
	}

	sort.Slice(items, func(i, j int) bool {
		if items[i].UpdateAvailable != items[j].UpdateAvailable {
			return items[i].UpdateAvailable
		}
		if items[i].IsKeyDevice != items[j].IsKeyDevice {
			return items[i].IsKeyDevice
		}
		ri, rj := statusRank(items[i].Status), statusRank(items[j].Status)
		if ri != rj {
			return ri < rj
		}
		return items[i].AgeDays > items[j].AgeDays
	})

	// Group by hardware category (Gráficos, Red, Audio, Bluetooth, Almacenamiento, USB, etc.)
	groupMap := make(map[string]*HardwareDriverGroup)
	var groupOrder []string
	for _, it := range items {
		gid := strings.ToLower(it.ClassLabel)
		g, ok := groupMap[gid]
		if !ok {
			g = &HardwareDriverGroup{
				ClassID:    gid,
				ClassLabel: it.ClassLabel,
				IsKeyGroup: it.IsKeyDevice,
			}
			groupMap[gid] = g
			groupOrder = append(groupOrder, gid)
		}
		g.Drivers = append(g.Drivers, it)
		if it.UpdateAvailable {
			g.UpdatesCount++
		}
		if it.Status == "obsolete" {
			g.ObsoleteCount++
		}
	}

	groups := make([]HardwareDriverGroup, 0, len(groupOrder))
	for _, gid := range groupOrder {
		groups = append(groups, *groupMap[gid])
	}
	sort.Slice(groups, func(i, j int) bool {
		if (groups[i].UpdatesCount > 0) != (groups[j].UpdatesCount > 0) {
			return groups[i].UpdatesCount > 0
		}
		if groups[i].IsKeyGroup != groups[j].IsKeyGroup {
			return groups[i].IsKeyGroup
		}
		if groups[i].ObsoleteCount != groups[j].ObsoleteCount {
			return groups[i].ObsoleteCount > groups[j].ObsoleteCount
		}
		return groups[i].ClassLabel < groups[j].ClassLabel
	})

	return &DriverScanResult{
		TotalDrivers:      len(items),
		VeryObsoleteCount: veryObs,
		AgingCount:        aging,
		PendingUpdates:    len(pendingUpdates),
		ElapsedMs:         time.Since(start).Milliseconds(),
		Items:             items,
		Groups:            groups,
		UnmatchedUpdates:  unmatched,
	}, nil
}

// CheckWindowsDriverUpdates queries the official Windows Update COM API for pending driver updates.
func CheckWindowsDriverUpdates(ctx context.Context) (*DriverUpdateCheckResult, error) {
	start := time.Now()

	runCtx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()

	psScript := `
$ErrorActionPreference = 'Stop'
$session = New-Object -ComObject Microsoft.Update.Session
$searcher = $session.CreateUpdateSearcher()
$result = $searcher.Search("IsInstalled=0 and Type='Driver'")
$list = @()
foreach ($u in $result.Updates) {
    $list += [PSCustomObject]@{
        updateId = $u.Identity.UpdateID
        title = $u.Title
        description = $u.Description
        driverClass = $u.DriverClass
        driverModel = $u.DriverModel
        sizeBytes = [int64]$u.MaxDownloadSize
    }
}
$list | ConvertTo-Json -Compress
`
	cmd := hiddenCmd(runCtx, "powershell", "-NoProfile", "-NonInteractive", "-Command", psScript)
	var out bytes.Buffer
	var errBuf bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &errBuf
	if err := cmd.Run(); err != nil {
		return &DriverUpdateCheckResult{
			ElapsedMs: time.Since(start).Milliseconds(),
			Error:     "No se pudo consultar Windows Update en este momento.",
			Updates:   []WindowsUpdateDriver{},
		}, nil
	}

	raw := strings.TrimSpace(out.String())
	if raw == "" || raw == "null" {
		return &DriverUpdateCheckResult{
			ElapsedMs: time.Since(start).Milliseconds(),
			Updates:   []WindowsUpdateDriver{},
		}, nil
	}

	var updates []WindowsUpdateDriver
	if strings.HasPrefix(raw, "[") {
		_ = json.Unmarshal([]byte(raw), &updates)
	} else {
		var single WindowsUpdateDriver
		if err := json.Unmarshal([]byte(raw), &single); err == nil && single.Title != "" {
			updates = append(updates, single)
		}
	}

	return &DriverUpdateCheckResult{
		AvailableCount: len(updates),
		ElapsedMs:      time.Since(start).Milliseconds(),
		Updates:        updates,
	}, nil
}

// OpenWindowsUpdateDrivers opens the native Windows Update optional driver updates settings page.
func OpenWindowsUpdateDrivers() error {
	return exec.Command("cmd", "/c", "start", "", "ms-settings:windowsupdate-optionalupdates").Start()
}

func getTempDir() string {
	return os.TempDir()
}

func writeUTF8File(path, content string) error {
	// Write with UTF-8 BOM so Windows PowerShell 5.1 reads accented characters properly
	bom := []byte{0xEF, 0xBB, 0xBF}
	return os.WriteFile(path, append(bom, []byte(content)...), 0o600)
}

// InstallDriverUpdatesByIDs installs specific official signed hardware drivers by their UpdateID
// (or all pending driver updates if updateIDs is empty) without opening the Windows Update app.
func InstallDriverUpdatesByIDs(ctx context.Context, updateIDs []string, label string) (*UpgradeResult, error) {
	quoted := make([]string, 0, len(updateIDs))
	for _, id := range updateIDs {
		clean := strings.ReplaceAll(strings.TrimSpace(id), "'", "")
		if clean != "" {
			quoted = append(quoted, "'"+clean+"'")
		}
	}
	idArray := "@(" + strings.Join(quoted, ",") + ")"

	psInner := fmt.Sprintf(`
$targetIds = %s
Write-Host "Preparando actualización oficial de hardware: %s" -ForegroundColor Cyan
$session = New-Object -ComObject Microsoft.Update.Session
$searcher = $session.CreateUpdateSearcher()
$result = $searcher.Search("IsInstalled=0 and Type='Driver'")
$toInstall = New-Object -ComObject Microsoft.Update.UpdateColl
foreach ($u in $result.Updates) {
    if ($targetIds.Count -eq 0 -or ($targetIds -contains $u.Identity.UpdateID)) {
        Write-Host (" -> " + $u.Title) -ForegroundColor Yellow
        if ($u.EulaAccepted -eq $false) { $u.AcceptEula() }
        [void]$toInstall.Add($u)
    }
}
if ($toInstall.Count -eq 0) {
    Write-Host "Este hardware ya está al día." -ForegroundColor Green
    Start-Sleep -Seconds 2
    exit 0
}
Write-Host "Descargando driver(s) firmado(s)..." -ForegroundColor Cyan
$downloader = $session.CreateUpdateDownloader()
$downloader.Updates = $toInstall
[void]$downloader.Download()
Write-Host "Instalando..." -ForegroundColor Cyan
$installer = $session.CreateUpdateInstaller()
$installer.Updates = $toInstall
$instRes = $installer.Install()
Write-Host ("Finalizado. Resultado: " + $instRes.ResultCode + " | Reinicio requerido: " + $instRes.RebootRequired) -ForegroundColor Green
Read-Host "Presiona Enter para cerrar"
`, idArray, strings.ReplaceAll(label, `"`, `'`))

	scriptPath := fmt.Sprintf(`%s\weight_driver_install.ps1`, strings.TrimRight(getTempDir(), `\`))
	if err := writeUTF8File(scriptPath, psInner); err != nil {
		return &UpgradeResult{Success: false, Message: err.Error()}, nil
	}

	launch := fmt.Sprintf(`Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','%s'`, strings.ReplaceAll(scriptPath, "'", "''"))
	cmd := hiddenCmd(ctx, "powershell", "-NoProfile", "-NonInteractive", "-Command", launch)
	if err := cmd.Run(); err != nil {
		return &UpgradeResult{
			Success: false,
			Message: "No se pudo iniciar la instalación (requiere permisos de administrador).",
		}, nil
	}
	return &UpgradeResult{
		Success: true,
		Message: fmt.Sprintf("Instalando actualización oficial para %s (acepta el aviso de administrador).", label),
	}, nil
}
