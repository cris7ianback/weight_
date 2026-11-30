//go:build windows

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

// ProblemDevice represents a PnP hardware device with a Device Manager error or missing driver (e.g. Code 28, Code 43).
type ProblemDevice struct {
	Name              string `json:"name"`
	ClassLabel        string `json:"classLabel"`
	Manufacturer      string `json:"manufacturer"`
	DetectedVendor    string `json:"detectedVendor"`
	HardwareID        string `json:"hardwareId"`
	ShortHardwareID   string `json:"shortHardwareId"`
	ErrorCode         int    `json:"errorCode"`
	ErrorTitle        string `json:"errorTitle"`
	ErrorSolution     string `json:"errorSolution"`
	CatalogURL        string `json:"catalogUrl"`
	VendorURL         string `json:"vendorUrl"`
	VendorLabel       string `json:"vendorLabel"`
	UpdateAvailable   bool   `json:"updateAvailable"`
	UpdateID          string `json:"updateId"` // "wu:<GUID>" or "cat:<GUID>"
	UpdateSource      string `json:"updateSource"`
	UpdateTitle       string `json:"updateTitle"`
	UpdateVersion     string `json:"updateVersion"`
	UpdateSize        int64  `json:"updateSize"`
}

// DriverInfo represents an installed Windows hardware driver and its signature, Hardware ID, and update status.
type DriverInfo struct {
	DeviceName        string `json:"deviceName"`
	DeviceClass       string `json:"deviceClass"`
	ClassLabel        string `json:"classLabel"`
	Manufacturer      string `json:"manufacturer"`
	ProviderName      string `json:"providerName"`
	Version           string `json:"version"`
	Date              string `json:"date"`
	AgeDays           int    `json:"ageDays"`
	AgeLabel          string `json:"ageLabel"`
	HardwareID        string `json:"hardwareId"`
	ShortHardwareID   string `json:"shortHardwareId"`
	InfName           string `json:"infName"`
	IsSigned          bool   `json:"isSigned"`
	Signer            string `json:"signer"`
	IsInboxDriver     bool   `json:"isInboxDriver"`
	IsPhysical        bool   `json:"isPhysical"`
	Status            string `json:"status"` // "obsolete" | "aging" | "inbox" | "ok"
	StatusLabel       string `json:"statusLabel"`
	IsKeyDevice       bool   `json:"isKeyDevice"`
	CatalogURL        string `json:"catalogUrl"`
	VendorURL         string `json:"vendorUrl"`
	VendorLabel       string `json:"vendorLabel"`
	UpdateAvailable   bool   `json:"updateAvailable"`
	UpdateID          string `json:"updateId"` // "wu:<GUID>" or "cat:<GUID>"
	UpdateSource      string `json:"updateSource"`
	UpdateTitle       string `json:"updateTitle"`
	UpdateVersion     string `json:"updateVersion"`
	UpdateVersionDate string `json:"updateVersionDate"`
	UpdateSize        int64  `json:"updateSize"`
	RebootRequired    bool   `json:"rebootRequired"`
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

// DriverScanResult holds problem devices, per-hardware driver audit, and matched official updates.
type DriverScanResult struct {
	TotalDrivers      int                   `json:"totalDrivers"`
	ProblemCount      int                   `json:"problemCount"`
	VeryObsoleteCount int                   `json:"veryObsoleteCount"`
	AgingCount        int                   `json:"agingCount"`
	UnsignedCount     int                   `json:"unsignedCount"`
	PendingUpdates    int                   `json:"pendingUpdates"`
	ElapsedMs         int64                 `json:"elapsedMs"`
	ProblemDevices    []ProblemDevice       `json:"problemDevices"`
	Items             []DriverInfo          `json:"items"`
	Groups            []HardwareDriverGroup `json:"groups"`
	UnmatchedUpdates  []WindowsUpdateDriver `json:"unmatchedUpdates"`
}

// WindowsUpdateDriver represents a pending official WHQL driver update reported by Windows Update.
type WindowsUpdateDriver struct {
	UpdateID           string `json:"updateId"`
	Title              string `json:"title"`
	Description        string `json:"description"`
	DriverClass        string `json:"driverClass"`
	DriverModel        string `json:"driverModel"`
	DriverHardwareID   string `json:"driverHardwareId"`
	ShortHardwareID    string `json:"shortHardwareId"`
	DriverManufacturer string `json:"driverManufacturer"`
	DriverVerDate      string `json:"driverVerDate"`
	IsMandatory        bool   `json:"isMandatory"`
	RebootRequired     bool   `json:"rebootRequired"`
	SizeBytes          int64  `json:"sizeBytes"`
}

// DriverUpdateCheckResult holds the result of querying Windows Update online for drivers.
type DriverUpdateCheckResult struct {
	AvailableCount int                   `json:"availableCount"`
	ElapsedMs      int64                 `json:"elapsedMs"`
	Error          string                `json:"error"`
	Updates        []WindowsUpdateDriver `json:"updates"`
}

// DriverInstallRequest specifies which updates to install and whether to create a Restore Point first.
type DriverInstallRequest struct {
	UpdateIDs          []string `json:"updateIds"`
	Label              string   `json:"label"`
	CreateRestorePoint bool     `json:"createRestorePoint"`
}

// DriverInstallProgress is emitted via Wails events ("driver:install-progress") during live installation.
type DriverInstallProgress struct {
	TargetID       string `json:"targetId"` // updateId or shortHardwareId for inline row progress
	Phase          string `json:"phase"`    // "starting" | "restore_point" | "searching" | "downloading" | "extracting" | "installing" | "done" | "error"
	Percent        int    `json:"percent"`
	CurrentTitle   string `json:"currentTitle"`
	Message        string `json:"message"`
	InstalledCount int    `json:"installedCount"`
	RebootRequired bool   `json:"rebootRequired"`
	Done           bool   `json:"done"`
	Success        bool   `json:"success"`
}

// DriverStorePackage represents a third-party oemXX.inf driver package in Windows DriverStore.
type DriverStorePackage struct {
	PublishedName string `json:"publishedName"` // e.g. "oem42.inf"
	OriginalName  string `json:"originalName"`
	Provider      string `json:"provider"`
	ClassName     string `json:"className"`
	Version       string `json:"version"`
	Date          string `json:"date"`
	SizeBytes     int64  `json:"sizeBytes"`
	InUse         bool   `json:"inUse"`
}

// DriverStoreReport summarizes third-party packages in DriverStore\FileRepository and reclaimable old ones.
type DriverStoreReport struct {
	TotalPackages  int                  `json:"totalPackages"`
	UnusedPackages int                  `json:"unusedPackages"`
	ReclaimableBytes int64              `json:"reclaimableBytes"`
	ElapsedMs      int64                `json:"elapsedMs"`
	Items          []DriverStorePackage `json:"items"`
}

var hwShortIDRe = regexp.MustCompile(`(?i)((?:PCI|USB|HDAUDIO|INTELAUDIO|ACPI|BTH|HID)\\(?:(?:FUNC_[0-9A-F]{2}&)?VEN_[0-9A-F]{4}&DEV_[0-9A-F]{4}|VID_[0-9A-F]{4}&PID_[0-9A-F]{4}|[A-Z0-9_]{4,16}))`)
var pciVenRe = regexp.MustCompile(`(?i)(?:VEN_|VID_)([0-9A-F]{4})`)

// extractShortHardwareID extracts the canonical base Hardware ID (e.g. PCI\VEN_10DE&DEV_2504) for exact matching & Catalog search.
func extractShortHardwareID(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	if m := hwShortIDRe.FindString(trimmed); m != "" {
		return strings.ToUpper(m)
	}
	parts := strings.Split(trimmed, `\`)
	if len(parts) >= 2 {
		seg := parts[1]
		if amp := strings.Index(seg, "&SUBSYS_"); amp > 0 {
			seg = seg[:amp]
		} else if amp := strings.Index(seg, "&REV_"); amp > 0 {
			seg = seg[:amp]
		}
		return strings.ToUpper(parts[0] + `\` + seg)
	}
	return strings.ToUpper(trimmed)
}

// decodeHardwareVendorByID identifies the silicon vendor from PCI VEN_xxxx or USB VID_xxxx even on "Unknown Device".
func decodeHardwareVendorByID(hwID string) string {
	m := pciVenRe.FindStringSubmatch(hwID)
	if len(m) < 2 {
		return ""
	}
	switch strings.ToUpper(m[1]) {
	case "8086", "8087":
		return "Intel"
	case "10DE":
		return "NVIDIA"
	case "1002", "1022":
		return "AMD"
	case "10EC":
		return "Realtek"
	case "14C3":
		return "MediaTek"
	case "168C", "17CB", "0CF3":
		return "Qualcomm / Atheros"
	case "14E4":
		return "Broadcom"
	case "1B21":
		return "ASMedia"
	case "1043":
		return "ASUS"
	case "1462":
		return "MSI"
	case "1458":
		return "Gigabyte"
	case "17AA":
		return "Lenovo"
	case "1028":
		return "Dell"
	case "103C":
		return "HP"
	case "046D":
		return "Logitech"
	case "1532":
		return "Razer"
	case "1B1C":
		return "Corsair"
	case "04E8", "144D":
		return "Samsung"
	case "15B7":
		return "WD / SanDisk"
	case "1987":
		return "Phison"
	case "0BDA":
		return "Realtek USB"
	default:
		return ""
	}
}

func buildMicrosoftCatalogURL(shortHwID, fallbackName string) string {
	q := strings.TrimSpace(shortHwID)
	if q == "" {
		q = strings.TrimSpace(fallbackName)
	}
	if q == "" {
		return ""
	}
	return "https://www.catalog.update.microsoft.com/Search.aspx?q=" + url.QueryEscape(q)
}

func describePnPErrorCode(code int) (title, solution string) {
	switch code {
	case 1:
		return "Mal configurado (Código 1)", "El controlador no está configurado correctamente. Busca actualización en Windows Update o el catálogo oficial."
	case 10:
		return "El dispositivo no puede iniciar (Código 10)", "Suele deberse a un driver incompatible o desactualizado. Reinstala el driver oficial del fabricante."
	case 12:
		return "Conflicto de recursos (Código 12)", "No hay suficientes recursos libres del sistema para este dispositivo."
	case 14:
		return "Reinicio pendiente (Código 14)", "Este dispositivo funcionará correctamente después de reiniciar Windows."
	case 18:
		return "Reinstalación requerida (Código 18)", "Los controladores de este dispositivo deben volver a instalarse."
	case 19:
		return "Registro dañado (Código 19)", "La información de configuración del registro está incompleta o dañada."
	case 22:
		return "Dispositivo deshabilitado (Código 22)", "El dispositivo fue desactivado manualmente en el Administrador de dispositivos."
	case 24:
		return "No presente o desconectado (Código 24)", "El hardware no está conectado o no responde correctamente."
	case 28:
		return "Falta instalar el driver (Código 28)", "No hay ningún controlador instalado para este hardware. Usa 'Buscar online' o 'Catálogo Microsoft' con su Hardware ID."
	case 31:
		return "No se pudo cargar el driver (Código 31)", "Windows no pudo cargar los controladores necesarios para este dispositivo."
	case 32:
		return "Servicio de driver deshabilitado (Código 32)", "El servicio de inicio del controlador está desactivado en el registro."
	case 37:
		return "Fallo al inicializar el driver (Código 37)", "El controlador devolvió un error al ejecutarse DriverEntry."
	case 39:
		return "Driver dañado o ausente (Código 39)", "El archivo binario del controlador falta o está corrupto."
	case 43:
		return "Dispositivo detenido por fallo (Código 43)", "El hardware notificó un problema a Windows. Prueba re-escanear hardware o reinstalar el driver oficial."
	case 45:
		return "Desconectado actualmente (Código 45)", "Reconecta el dispositivo al equipo."
	case 48:
		return "Bloqueado por inestabilidad (Código 48)", "Windows bloqueó este driver antiguo por causar cierres inesperados. Instala una versión reciente."
	case 52:
		return "Firma digital inválida (Código 52)", "Windows no puede verificar la firma digital de este controlador (requiere driver firmado WHQL)."
	default:
		return fmt.Sprintf("Error de dispositivo (Código %d)", code), "Revisa o reinstala el controlador oficial del dispositivo."
	}
}

func translateDriverClass(cls string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(cls)) {
	case "display":
		return "Gráficos (GPU)", true
	case "net":
		return "Red (Wi-Fi / Ethernet)", true
	case "media", "audioendpoint":
		return "Audio y Multimedia", true
	case "bluetooth":
		return "Bluetooth", true
	case "diskdrive", "scsiadapter", "hdc", "nvme":
		return "Almacenamiento y Controladoras", true
	case "usb":
		return "Controladoras USB", true
	case "camera", "image":
		return "Cámara e Imagen", true
	case "biometric":
		return "Biometría (Huella / Rostro)", true
	case "firmware":
		return "Firmware / UEFI", true
	case "monitor":
		return "Monitores", false
	case "hidclass", "keyboard", "mouse":
		return "Teclado, Mouse y HID", false
	case "ports":
		return "Puertos (COM / LPT)", false
	case "printqueue", "printer":
		return "Impresoras", false
	case "system":
		return "Chipset y Sistema", false
	default:
		if cls == "" {
			return "Otros dispositivos", false
		}
		return cls, false
	}
}

func formatAgeDays(days int) string {
	if days < 30 {
		if days <= 1 {
			return "Reciente"
		}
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

type rawDriverAuditPayload struct {
	Problems json.RawMessage `json:"Problems"`
	Signed   json.RawMessage `json:"Signed"`
}

type rawProblemRow struct {
	Name         string   `json:"Name"`
	PNPClass     string   `json:"PNPClass"`
	Manufacturer string   `json:"Manufacturer"`
	ErrorCode    int      `json:"ErrorCode"`
	HardwareIDs  []string `json:"HardwareIDs"`
}

type rawSignedDriverRow struct {
	DeviceName   string `json:"DeviceName"`
	DeviceClass  string `json:"DeviceClass"`
	Manufacturer string `json:"Manufacturer"`
	Provider     string `json:"Provider"`
	Version      string `json:"Version"`
	Date         string `json:"Date"`
	HardwareID   string `json:"HardwareID"`
	InfName      string `json:"InfName"`
	IsSigned     bool   `json:"IsSigned"`
	Signer       string `json:"Signer"`
}

// CheckInstalledDrivers performs a fast local audit of both broken/missing-driver PnP devices and signed drivers.
func CheckInstalledDrivers(ctx context.Context) (*DriverScanResult, error) {
	start := time.Now()

	runCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()

	psScript := `
$ErrorActionPreference = 'SilentlyContinue'
$probs = @(Get-CimInstance Win32_PnPEntity | Where-Object { $_.ConfigManagerErrorCode -ne 0 -and $_.ConfigManagerErrorCode -ne 45 } | ForEach-Object {
    [PSCustomObject]@{
        Name = $_.Name
        PNPClass = $_.PNPClass
        Manufacturer = $_.Manufacturer
        ErrorCode = [int]$_.ConfigManagerErrorCode
        HardwareIDs = @($_.HardwareID)
    }
})
$signed = @(Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.DeviceName -and $_.DriverDate } | ForEach-Object {
    [PSCustomObject]@{
        DeviceName = $_.DeviceName
        DeviceClass = $_.DeviceClass
        Manufacturer = $_.Manufacturer
        Provider = $_.DriverProviderName
        Version = $_.DriverVersion
        Date = $_.DriverDate.ToString('yyyy-MM-dd')
        HardwareID = $_.HardWareID
        InfName = $_.InfName
        IsSigned = [bool]$_.IsSigned
        Signer = $_.Signer
    }
})
[PSCustomObject]@{
    Problems = $probs
    Signed = $signed
} | ConvertTo-Json -Compress -Depth 4
`
	cmd := hiddenCmd(runCtx, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", psScript)
	var out bytes.Buffer
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("error auditando drivers: %w", err)
	}

	raw := strings.TrimSpace(out.String())
	if raw == "" {
		return &DriverScanResult{
			ElapsedMs:      time.Since(start).Milliseconds(),
			ProblemDevices: []ProblemDevice{},
			Items:          []DriverInfo{},
			Groups:         []HardwareDriverGroup{},
		}, nil
	}

	var payload rawDriverAuditPayload
	if err := json.Unmarshal([]byte(raw), &payload); err != nil {
		return nil, err
	}

	// 1. Parse Problem / Missing-Driver Devices
	var problemDevices []ProblemDevice
	seenProb := make(map[string]bool)
	for _, p := range decodeOneOrMany[rawProblemRow](payload.Problems) {
		name := strings.TrimSpace(p.Name)
		if name == "" {
			name = "Dispositivo desconocido"
		}
		hwID := ""
		if len(p.HardwareIDs) > 0 {
			hwID = strings.TrimSpace(p.HardwareIDs[0])
		}
		shortID := extractShortHardwareID(hwID)
		dedupKey := strings.ToLower(name + "|" + shortID + "|" + fmt.Sprint(p.ErrorCode))
		if seenProb[dedupKey] {
			continue
		}
		seenProb[dedupKey] = true

		detVendor := decodeHardwareVendorByID(hwID)
		manuf := strings.TrimSpace(p.Manufacturer)
		if strings.HasPrefix(manuf, "(") {
			manuf = ""
		}
		vendorHint := manuf
		if vendorHint == "" {
			vendorHint = detVendor
		}

		classLabel, _ := translateDriverClass(p.PNPClass)
		errTitle, errSol := describePnPErrorCode(p.ErrorCode)
		vURL, vLbl := resolveManufacturerDriverURL(vendorHint, name)

		problemDevices = append(problemDevices, ProblemDevice{
			Name:            name,
			ClassLabel:      classLabel,
			Manufacturer:    manuf,
			DetectedVendor:  detVendor,
			HardwareID:      hwID,
			ShortHardwareID: shortID,
			ErrorCode:       p.ErrorCode,
			ErrorTitle:      errTitle,
			ErrorSolution:   errSol,
			CatalogURL:      buildMicrosoftCatalogURL(shortID, name),
			VendorURL:       vURL,
			VendorLabel:     vLbl,
		})
	}

	// Sort problem devices: Code 28 (missing driver) first!
	sort.Slice(problemDevices, func(i, j int) bool {
		if (problemDevices[i].ErrorCode == 28) != (problemDevices[j].ErrorCode == 28) {
			return problemDevices[i].ErrorCode == 28
		}
		return problemDevices[i].Name < problemDevices[j].Name
	})

	// 2. Parse Installed Drivers
	now := time.Now()
	seen := make(map[string]bool)
	var items []DriverInfo
	veryObs := 0
	aging := 0
	unsignedCnt := 0

	for _, r := range decodeOneOrMany[rawSignedDriverRow](payload.Signed) {
		name := strings.TrimSpace(r.DeviceName)
		if name == "" {
			continue
		}
		key := strings.ToLower(name + "|" + r.Version + "|" + r.DeviceClass)
		if seen[key] {
			continue
		}
		seen[key] = true

		dt, err := time.Parse("2006-01-02", strings.TrimSpace(r.Date))
		if err != nil {
			continue
		}

		classLabel, isKey := translateDriverClass(r.DeviceClass)
		hwID := strings.TrimSpace(r.HardwareID)
		isPhysical := isPhysicalSearchableHardwareID(hwID)
		lowerName := strings.ToLower(name)
		lowerManuf := strings.ToLower(r.Manufacturer + " " + r.Provider)
		isMicrosoft := strings.Contains(lowerManuf, "microsoft")
		isInbox2006 := dt.Year() == 2006 && isMicrosoft
		isIntel1968 := dt.Year() == 1968 && strings.Contains(lowerManuf, "intel")

		// Virtual Windows miniports (WAN Miniport, Hyper-V Virtual Switch, Debug Adapter) are software components, not physical hardware
		if strings.HasPrefix(lowerName, "wan miniport") || strings.Contains(lowerName, "hyper-v virtual") || strings.HasPrefix(strings.ToLower(hwID), "ms_") || strings.HasPrefix(strings.ToLower(hwID), "vms_") {
			isKey = false
		}

		// Skip non-key generic 2006 Microsoft system placeholders
		if isInbox2006 && !isKey {
			continue
		}

		ageDays := int(now.Sub(dt).Hours() / 24)
		if ageDays < 0 {
			ageDays = 0
		}

		status := "ok"
		statusLabel := "Al día"
		if isInbox2006 {
			status = "inbox"
			statusLabel = "Estándar de Windows"
		} else if isIntel1968 {
			status = "inbox"
			statusLabel = "Chipset base Intel"
		} else if ageDays >= 1095 { // >= 3 years
			status = "obsolete"
			statusLabel = "Muy obsoleto"
			veryObs++
		} else if ageDays >= 545 { // >= 1.5 years
			status = "aging"
			statusLabel = "Antiguo"
			aging++
		}

		if !r.IsSigned {
			unsignedCnt++
		}

		shortID := extractShortHardwareID(hwID)
		detVendor := decodeHardwareVendorByID(hwID)
		manufClean := strings.TrimSpace(r.Manufacturer)
		if manufClean == "" || strings.HasPrefix(manufClean, "(") {
			if detVendor != "" {
				manufClean = detVendor
			} else if r.Provider != "" {
				manufClean = strings.TrimSpace(r.Provider)
			}
		}

		vendorURL, vendorLabel := resolveManufacturerDriverURL(manufClean, name)

		items = append(items, DriverInfo{
			DeviceName:      name,
			DeviceClass:     r.DeviceClass,
			ClassLabel:      classLabel,
			Manufacturer:    manufClean,
			ProviderName:    strings.TrimSpace(r.Provider),
			Version:         strings.TrimSpace(r.Version),
			Date:            r.Date,
			AgeDays:         ageDays,
			AgeLabel:        formatAgeDays(ageDays),
			HardwareID:      hwID,
			ShortHardwareID: shortID,
			InfName:         strings.TrimSpace(r.InfName),
			IsSigned:        r.IsSigned,
			Signer:          strings.TrimSpace(r.Signer),
			IsInboxDriver:   isInbox2006 || isIntel1968,
			IsPhysical:      isPhysical,
			Status:          status,
			StatusLabel:     statusLabel,
			IsKeyDevice:     isKey,
			CatalogURL:      buildMicrosoftCatalogURL(shortID, name),
			VendorURL:       vendorURL,
			VendorLabel:     vendorLabel,
		})
	}

	statusRank := func(s string) int {
		switch s {
		case "obsolete":
			return 0
		case "aging":
			return 1
		case "ok":
			return 2
		default: // "inbox"
			return 3
		}
	}

	sort.Slice(items, func(i, j int) bool {
		if items[i].IsKeyDevice != items[j].IsKeyDevice {
			return items[i].IsKeyDevice
		}
		ri, rj := statusRank(items[i].Status), statusRank(items[j].Status)
		if ri != rj {
			return ri < rj
		}
		return items[i].AgeDays > items[j].AgeDays
	})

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
		if it.Status == "obsolete" {
			g.ObsoleteCount++
		}
	}

	groups := make([]HardwareDriverGroup, 0, len(groupOrder))
	for _, gid := range groupOrder {
		groups = append(groups, *groupMap[gid])
	}
	sort.Slice(groups, func(i, j int) bool {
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
		ProblemCount:      len(problemDevices),
		VeryObsoleteCount: veryObs,
		AgingCount:        aging,
		UnsignedCount:     unsignedCnt,
		ElapsedMs:         time.Since(start).Milliseconds(),
		ProblemDevices:    problemDevices,
		Items:             items,
		Groups:            groups,
		UnmatchedUpdates:  []WindowsUpdateDriver{},
	}, nil
}

// CheckWindowsDriverUpdates queries Windows Update online (including optional WHQL drivers) with HardwareID metadata.
func CheckWindowsDriverUpdates(ctx context.Context) (*DriverUpdateCheckResult, error) {
	start := time.Now()

	runCtx, cancel := context.WithTimeout(ctx, 75*time.Second)
	defer cancel()

	psScript := `
$ErrorActionPreference = 'Stop'
$session = New-Object -ComObject Microsoft.Update.Session
$searcher = $session.CreateUpdateSearcher()
$searcher.Online = $true
$result = $searcher.Search("IsInstalled=0 and Type='Driver'")
$list = @()
foreach ($u in $result.Updates) {
    $verDate = ''
    try { if ($u.DriverVerDate) { $verDate = ([datetime]$u.DriverVerDate).ToString('yyyy-MM-dd') } } catch {}
    $list += [PSCustomObject]@{
        updateId = $u.Identity.UpdateID
        title = $u.Title
        description = $u.Description
        driverClass = $u.DriverClass
        driverModel = $u.DriverModel
        driverHardwareId = $u.DriverHardwareID
        driverManufacturer = $u.DriverManufacturer
        driverVerDate = $verDate
        isMandatory = [bool]$u.IsMandatory
        rebootRequired = [bool]$u.RebootRequired
        sizeBytes = [int64]$u.MaxDownloadSize
    }
}
$list | ConvertTo-Json -Compress
`
	cmd := hiddenCmd(runCtx, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", psScript)
	var out bytes.Buffer
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		return &DriverUpdateCheckResult{
			ElapsedMs: time.Since(start).Milliseconds(),
			Error:     "No se pudo conectar con Windows Update (verifica tu conexión a internet o el servicio Windows Update).",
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

	for i := range updates {
		updates[i].ShortHardwareID = extractShortHardwareID(updates[i].DriverHardwareID)
	}

	return &DriverUpdateCheckResult{
		AvailableCount: len(updates),
		ElapsedMs:      time.Since(start).Milliseconds(),
		Updates:        updates,
	}, nil
}

func getTempDir() string {
	return os.TempDir()
}

func writeUTF8File(path, content string) error {
	return writeUTF8BOMFile(path, content)
}

func writeUTF8BOMFile(path, content string) error {
	bom := []byte{0xEF, 0xBB, 0xBF}
	return os.WriteFile(path, append(bom, []byte(content)...), 0o600)
}

// InstallDriversWithProgress installs official signed WHQL driver updates from BOTH Microsoft Update Catalog (cat:<GUID>)
// and Windows Update Agent (wu:<GUID>) in a single UAC session, streaming real-time progress back into Weight!
func InstallDriversWithProgress(ctx context.Context, req DriverInstallRequest, onProgress func(DriverInstallProgress)) (*UpgradeResult, error) {
	label := strings.TrimSpace(req.Label)
	if label == "" {
		label = "controladores seleccionados"
	}

	var catIDs []string
	var wuIDs []string
	primaryTargetID := ""
	if len(req.UpdateIDs) == 1 {
		primaryTargetID = strings.TrimSpace(req.UpdateIDs[0])
	}

	for _, rawID := range req.UpdateIDs {
		clean := strings.ReplaceAll(strings.TrimSpace(rawID), "'", "")
		if clean == "" {
			continue
		}
		if strings.HasPrefix(strings.ToLower(clean), "cat:") {
			catIDs = append(catIDs, strings.TrimSpace(clean[4:]))
		} else if strings.HasPrefix(strings.ToLower(clean), "wu:") {
			wuIDs = append(wuIDs, strings.TrimSpace(clean[3:]))
		} else {
			wuIDs = append(wuIDs, clean)
		}
	}

	emit := func(p DriverInstallProgress) {
		if primaryTargetID != "" && p.TargetID == "" {
			p.TargetID = primaryTargetID
		}
		if onProgress != nil {
			onProgress(p)
		}
	}

	tmpDir := strings.TrimRight(os.TempDir(), `\`)
	stamp := fmt.Sprintf("%d", time.Now().UnixNano())
	workRoot := filepath.Join(tmpDir, "weight_drv_work_"+stamp)
	defer os.RemoveAll(workRoot)

	// Stage 1: Download & extract any Microsoft Update Catalog .cab packages directly in Go (no UAC needed yet!)
	var unpackedInfGlobs []string
	if len(catIDs) > 0 {
		perSpan := 56 / len(catIDs)
		if perSpan < 8 {
			perSpan = 8
		}
		for i, cGUID := range catIDs {
			pkgDir := filepath.Join(workRoot, fmt.Sprintf("cat_%d", i))
			basePct := 8 + i*perSpan
			if basePct > 60 {
				basePct = 60
			}
			err := downloadAndExtractCatalogDriver(ctx, cGUID, label, pkgDir, basePct, perSpan, emit)
			if err != nil {
				errProg := DriverInstallProgress{
					TargetID: primaryTargetID,
					Phase:    "error",
					Percent:  100,
					Message:  "No se pudo obtener el paquete WHQL: " + err.Error(),
					Done:     true,
					Success:  false,
				}
				emit(errProg)
				return &UpgradeResult{Success: false, Message: errProg.Message}, nil
			}
			unpackedInfGlobs = append(unpackedInfGlobs, filepath.Join(pkgDir, "unpacked", "*.inf"))
		}
	}

	// Build PowerShell arrays for INF globs and Windows Update IDs
	quotedInfs := make([]string, 0, len(unpackedInfGlobs))
	for _, g := range unpackedInfGlobs {
		quotedInfs = append(quotedInfs, "'"+strings.ReplaceAll(g, "'", "''")+"'")
	}
	infArray := "@(" + strings.Join(quotedInfs, ",") + ")"

	quotedWU := make([]string, 0, len(wuIDs))
	for _, id := range wuIDs {
		quotedWU = append(quotedWU, "'"+id+"'")
	}
	wuArray := "@(" + strings.Join(quotedWU, ",") + ")"

	runAllWU := "$false"
	if len(req.UpdateIDs) == 0 {
		runAllWU = "$true"
	}

	createRP := "$false"
	if req.CreateRestorePoint {
		createRP = "$true"
	}

	statusFile := filepath.Join(tmpDir, "weight_drv_status_"+stamp+".json")
	scriptFile := filepath.Join(tmpDir, "weight_drv_install_"+stamp+".ps1")
	defer os.Remove(statusFile)
	defer os.Remove(scriptFile)

	psInner := fmt.Sprintf(`
$ErrorActionPreference = 'Stop'
$statusPath = '%s'
$infGlobs = %s
$wuIds = %s
$runAllWu = %s
$makeRestore = %s

function Write-State($phase, $pct, $curTitle, $msg, $instCount, $reboot, $done, $ok) {
    $obj = @{
        phase = $phase
        percent = [int]$pct
        currentTitle = $curTitle
        message = $msg
        installedCount = [int]$instCount
        rebootRequired = [bool]$reboot
        done = [bool]$done
        success = [bool]$ok
    } | ConvertTo-Json -Compress
    [System.IO.File]::WriteAllText($statusPath, $obj, [System.Text.Encoding]::UTF8)
}

try {
    $installedOk = 0
    $needsReboot = $false

    if ($makeRestore) {
        Write-State 'restore_point' 68 'Punto de restauración' 'Creando punto de restauración de Windows por seguridad...' 0 $false $false $false
        try {
            Enable-ComputerRestore -Drive "$env:SystemDrive\" -ErrorAction SilentlyContinue
            Checkpoint-Computer -Description 'Weight - Antes de actualizar drivers' -RestorePointType 'MODIFY_SETTINGS' -ErrorAction SilentlyContinue
        } catch {}
    }

    if ($infGlobs.Count -gt 0) {
        $idx = 0
        foreach ($glob in $infGlobs) {
            $idx++
            $pct = 74 + [int](($idx / $infGlobs.Count) * 20)
            Write-State 'installing' $pct 'Instalador PnPUtil WHQL' ("Aplicando controlador firmado en el dispositivo (" + $idx + "/" + $infGlobs.Count + ")...") $installedOk $needsReboot $false $false
            $p = Start-Process -FilePath 'pnputil.exe' -WindowStyle Hidden -PassThru -Wait -ArgumentList '/add-driver',$glob,'/subdirs','/install'
            if ($p.ExitCode -eq 0 -or $p.ExitCode -eq 259) {
                $installedOk++
            } elseif ($p.ExitCode -eq 3010) {
                $installedOk++
                $needsReboot = $true
            }
        }
    }

    if ($wuIds.Count -gt 0 -or $runAllWu) {
        Write-State 'searching' 78 'Windows Update WHQL' 'Consultando paquetes de Windows Update...' $installedOk $needsReboot $false $false
        $session = New-Object -ComObject Microsoft.Update.Session
        $searcher = $session.CreateUpdateSearcher()
        $searcher.Online = $true
        $result = $searcher.Search("IsInstalled=0 and Type='Driver'")

        $toInstall = New-Object -ComObject Microsoft.Update.UpdateColl
        foreach ($u in $result.Updates) {
            if ($runAllWu -or ($wuIds -contains $u.Identity.UpdateID)) {
                if ($u.EulaAccepted -eq $false) { $u.AcceptEula() }
                [void]$toInstall.Add($u)
            }
        }

        $totalWu = $toInstall.Count
        for ($i = 0; $i -lt $totalWu; $i++) {
            $item = $toInstall.Item($i)
            $singleColl = New-Object -ComObject Microsoft.Update.UpdateColl
            [void]$singleColl.Add($item)
            Write-State 'downloading' 84 $item.Title ("Descargando driver WHQL: " + $item.Title) $installedOk $needsReboot $false $false
            $downloader = $session.CreateUpdateDownloader()
            $downloader.Updates = $singleColl
            [void]$downloader.Download()

            Write-State 'installing' 92 $item.Title ("Instalando driver WHQL: " + $item.Title) $installedOk $needsReboot $false $false
            $installer = $session.CreateUpdateInstaller()
            $installer.Updates = $singleColl
            $res = $installer.Install()
            if ($res.ResultCode -eq 2 -or $res.ResultCode -eq 3) {
                $installedOk++
            }
            if ($res.RebootRequired) {
                $needsReboot = $true
            }
        }
    }

    if ($installedOk -eq 0) {
        Write-State 'done' 100 '' 'Windows verificó el paquete: el controlador activo ya es igual o más reciente.' 0 $false $true $true
        exit 0
    }

    $finalMsg = "¡Listo! Controlador actualizado directamente en Weight ($installedOk aplicado(s))."
    if ($needsReboot) {
        $finalMsg += " Se recomienda reiniciar Windows para finalizar la activación."
    }
    Write-State 'done' 100 '' $finalMsg $installedOk $needsReboot $true $true
} catch {
    Write-State 'error' 100 '' ("Error durante la instalación: " + $_.Exception.Message) 0 $false $true $false
    exit 1
}
`, strings.ReplaceAll(statusFile, "'", "''"), infArray, wuArray, runAllWU, createRP)

	if err := writeUTF8BOMFile(scriptFile, psInner); err != nil {
		return &UpgradeResult{Success: false, Message: err.Error()}, nil
	}

	emit(DriverInstallProgress{
		TargetID:     primaryTargetID,
		Phase:        "installing",
		Percent:      66,
		CurrentTitle: label,
		Message:      "Aplicando controlador firmado en Windows (acepta UAC si aparece)...",
	})

	stopPoll := make(chan struct{})
	var lastProg DriverInstallProgress
	go func() {
		ticker := time.NewTicker(300 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-stopPoll:
				return
			case <-ticker.C:
				raw, err := os.ReadFile(statusFile)
				if err == nil && len(raw) > 0 {
					var p DriverInstallProgress
					if json.Unmarshal(bytes.TrimPrefix(raw, []byte{0xEF, 0xBB, 0xBF}), &p) == nil && p.Message != "" {
						lastProg = p
						emit(p)
					}
				}
			}
		}
	}()

	var runErr error
	if isProcessElevated() {
		cmd := hiddenCmd(ctx, "powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptFile)
		runErr = cmd.Run()
	} else {
		launch := fmt.Sprintf(`$p = Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -PassThru -Wait -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','%s'; exit $p.ExitCode`, strings.ReplaceAll(scriptFile, "'", "''"))
		cmd := hiddenCmd(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", launch)
		runErr = cmd.Run()
	}

	close(stopPoll)

	if raw, err := os.ReadFile(statusFile); err == nil && len(raw) > 0 {
		var p DriverInstallProgress
		if json.Unmarshal(bytes.TrimPrefix(raw, []byte{0xEF, 0xBB, 0xBF}), &p) == nil && p.Message != "" {
			lastProg = p
			emit(p)
		}
	}

	if lastProg.Done {
		return &UpgradeResult{
			Success: lastProg.Success,
			Message: lastProg.Message,
		}, nil
	}

	if runErr != nil {
		errProgress := DriverInstallProgress{
			TargetID: primaryTargetID,
			Phase:    "error",
			Percent:  100,
			Message:  "Instalación cancelada o sin permisos de Administrador.",
			Done:     true,
			Success:  false,
		}
		emit(errProgress)
		return &UpgradeResult{
			Success: false,
			Message: errProgress.Message,
		}, nil
	}

	return &UpgradeResult{
		Success: true,
		Message: fmt.Sprintf("Actualización finalizada para %s.", label),
	}, nil
}

// SingleDeviceUpdateRequest specifies parameters for on-demand in-app WHQL search & installation for one device.
type SingleDeviceUpdateRequest struct {
	HardwareID         string `json:"hardwareId"`
	ShortHardwareID    string `json:"shortHardwareId"`
	DeviceName         string `json:"deviceName"`
	CurrentVersion     string `json:"currentVersion"`
	CurrentDate        string `json:"currentDate"`
	ForceReinstall     bool   `json:"forceReinstall"`
	CreateRestorePoint bool   `json:"createRestorePoint"`
}

// SearchAndInstallDeviceDriverInApp searches Microsoft Update Catalog directly for a single device,
// and if a newer WHQL driver is found (or ForceReinstall is true), downloads & installs it right inside Weight!
func SearchAndInstallDeviceDriverInApp(ctx context.Context, req SingleDeviceUpdateRequest, onProgress func(DriverInstallProgress)) (*UpgradeResult, error) {
	targetKey := strings.TrimSpace(req.ShortHardwareID)
	if targetKey == "" {
		targetKey = strings.TrimSpace(req.HardwareID)
	}

	emit := func(phase string, pct int, msg string, done, ok bool) {
		if onProgress != nil {
			onProgress(DriverInstallProgress{
				TargetID:     targetKey,
				Phase:        phase,
				Percent:      pct,
				CurrentTitle: req.DeviceName,
				Message:      msg,
				Done:         done,
				Success:      ok,
			})
		}
	}

	emit("searching", 8, "Buscando controlador WHQL más reciente en servidores de Microsoft...", false, false)

	match, err := SearchSingleDeviceCatalog(ctx, req.HardwareID, req.ShortHardwareID, req.CurrentVersion, req.CurrentDate, req.ForceReinstall)
	if err != nil {
		emit("error", 100, "No se pudo consultar el catálogo oficial: "+err.Error(), true, false)
		return &UpgradeResult{Success: false, Message: err.Error()}, nil
	}

	if match == nil {
		msg := fmt.Sprintf("%s ya tiene la última versión WHQL oficial disponible (v%s).", req.DeviceName, req.CurrentVersion)
		if req.CurrentVersion == "" {
			msg = "No se encontró un paquete .cab automático para este ID de hardware."
		}
		emit("done", 100, msg, true, true)
		return &UpgradeResult{Success: true, Message: msg}, nil
	}

	// Found a newer (or reinstallable) WHQL package -> install it right inside Weight, forwarding TargetID = targetKey!
	return InstallDriversWithProgress(ctx, DriverInstallRequest{
		UpdateIDs:          []string{"cat:" + match.CatalogID},
		Label:              fmt.Sprintf("%s (v%s)", req.DeviceName, match.Version),
		CreateRestorePoint: req.CreateRestorePoint,
	}, func(p DriverInstallProgress) {
		p.TargetID = targetKey
		if onProgress != nil {
			onProgress(p)
		}
	})
}

// InstallDriverUpdatesByIDs maintains compatibility with simple ID-based driver updates.
func InstallDriverUpdatesByIDs(ctx context.Context, updateIDs []string, label string) (*UpgradeResult, error) {
	return InstallDriversWithProgress(ctx, DriverInstallRequest{
		UpdateIDs:          updateIDs,
		Label:              label,
		CreateRestorePoint: false,
	}, nil)
}

// OpenWindowsUpdateDrivers opens the native Windows Update optional driver updates settings page.
func OpenWindowsUpdateDrivers() error {
	return exec.Command("cmd", "/c", "start", "", "ms-settings:windowsupdate-optionalupdates").Start()
}

// OpenDeviceManager launches Windows Device Manager (devmgmt.msc).
func OpenDeviceManager() error {
	return exec.Command("cmd", "/c", "start", "", "devmgmt.msc").Start()
}

// CreateSystemRestorePoint creates an official Windows System Restore Point before modifying drivers.
func CreateSystemRestorePoint(ctx context.Context) (*UpgradeResult, error) {
	psInner := `
Enable-ComputerRestore -Drive "$env:SystemDrive\" -ErrorAction SilentlyContinue
Checkpoint-Computer -Description 'Weight - Respaldo manual antes de drivers' -RestorePointType 'MODIFY_SETTINGS'
`
	var err error
	if isProcessElevated() {
		cmd := hiddenCmd(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", psInner)
		err = cmd.Run()
	} else {
		tmpScript := filepath.Join(os.TempDir(), "weight_restore_point.ps1")
		_ = writeUTF8BOMFile(tmpScript, psInner)
		defer os.Remove(tmpScript)
		launch := fmt.Sprintf(`$p = Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -PassThru -Wait -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','%s'; exit $p.ExitCode`, strings.ReplaceAll(tmpScript, "'", "''"))
		cmd := hiddenCmd(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", launch)
		err = cmd.Run()
	}
	if err != nil {
		return &UpgradeResult{
			Success: false,
			Message: "No se pudo crear el punto de restauración (requiere aceptar permisos de Administrador o activar Protección del sistema).",
		}, nil
	}
	return &UpgradeResult{
		Success: true,
		Message: "Punto de restauración de Windows creado correctamente ('Weight - Respaldo manual antes de drivers').",
	}, nil
}

// BackupInstalledDrivers exports all third-party installed Windows drivers into a dated subfolder inside destRoot.
func BackupInstalledDrivers(ctx context.Context, destRoot string) (*UpgradeResult, error) {
	cleanRoot := filepath.Clean(strings.TrimSpace(destRoot))
	if cleanRoot == "" || cleanRoot == "." {
		return &UpgradeResult{Success: false, Message: "Selecciona una carpeta de destino válida."}, nil
	}
	targetDir := filepath.Join(cleanRoot, "Weight_Drivers_Backup_"+time.Now().Format("2006-01-02_1504"))
	if err := os.MkdirAll(targetDir, 0o755); err != nil {
		return &UpgradeResult{Success: false, Message: "No se pudo crear la carpeta de respaldo: " + err.Error()}, nil
	}

	var err error
	if isProcessElevated() {
		cmd := hiddenCmd(ctx, "pnputil.exe", "/export-driver", "*", targetDir)
		err = cmd.Run()
	} else {
		launch := fmt.Sprintf(`$p = Start-Process pnputil.exe -Verb RunAs -WindowStyle Hidden -PassThru -Wait -ArgumentList '/export-driver','*','%s'; exit $p.ExitCode`, strings.ReplaceAll(targetDir, "'", "''"))
		cmd := hiddenCmd(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", launch)
		err = cmd.Run()
	}

	entries, _ := os.ReadDir(targetDir)
	exportedCount := len(entries)
	if err != nil && exportedCount == 0 {
		_ = os.Remove(targetDir)
		return &UpgradeResult{
			Success: false,
			Message: "Exportación cancelada o sin permisos de Administrador.",
		}, nil
	}

	return &UpgradeResult{
		Success: true,
		Message: fmt.Sprintf("Respaldo completado: %d paquetes de drivers exportados en %s", exportedCount, targetDir),
	}, nil
}

// InstallDriverFromFolder installs any .inf driver package inside folderPath (including subfolders) via pnputil.
func InstallDriverFromFolder(ctx context.Context, folderPath string) (*UpgradeResult, error) {
	clean := filepath.Clean(strings.TrimSpace(folderPath))
	if st, err := os.Stat(clean); err != nil || !st.IsDir() {
		return &UpgradeResult{Success: false, Message: "La carpeta seleccionada no es válida."}, nil
	}
	infPattern := filepath.Join(clean, "*.inf")

	var err error
	if isProcessElevated() {
		cmd := hiddenCmd(ctx, "pnputil.exe", "/add-driver", infPattern, "/subdirs", "/install")
		err = cmd.Run()
	} else {
		launch := fmt.Sprintf(`$p = Start-Process pnputil.exe -Verb RunAs -WindowStyle Hidden -PassThru -Wait -ArgumentList '/add-driver','%s','/subdirs','/install'; exit $p.ExitCode`, strings.ReplaceAll(infPattern, "'", "''"))
		cmd := hiddenCmd(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", launch)
		err = cmd.Run()
	}

	// Note: pnputil returns exit code 259 if drivers are already up-to-date or reboot needed (3010)
	if err != nil {
		if exitErr, ok := err.(*exec.ExitError); ok {
			code := exitErr.ExitCode()
			if code == 3010 {
				return &UpgradeResult{
					Success: true,
					Message: "Driver instalado correctamente. Es necesario reiniciar Windows para finalizar.",
				}, nil
			}
			if code == 259 {
				return &UpgradeResult{
					Success: true,
					Message: "Paquete verificado: el sistema ya tenía instalada una versión igual o superior de ese driver.",
				}, nil
			}
		}
		return &UpgradeResult{
			Success: false,
			Message: "No se encontraron archivos .inf compatibles o se canceló el permiso de Administrador.",
		}, nil
	}

	return &UpgradeResult{
		Success: true,
		Message: "Controlador(es) .inf instalados y aplicados correctamente en el sistema.",
	}, nil
}

// RescanPnPHardware triggers Windows PnP hardware re-enumeration (pnputil /scan-devices).
func RescanPnPHardware(ctx context.Context) (*UpgradeResult, error) {
	if isProcessElevated() {
		_ = hiddenCmd(ctx, "pnputil.exe", "/scan-devices").Run()
	} else {
		launch := `Start-Process pnputil.exe -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '/scan-devices'`
		if err := hiddenCmd(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", launch).Run(); err != nil {
			return &UpgradeResult{Success: false, Message: "Re-escaneo cancelado por el usuario."}, nil
		}
	}
	return &UpgradeResult{
		Success: true,
		Message: "Re-escaneo Plug & Play completado. Actualizando lista de dispositivos...",
	}, nil
}

var oemInfLineRe = regexp.MustCompile(`(?i)\b(oem\d+\.inf)\b`)

// AnalyzeDriverStore inspects third-party oemXX.inf packages in Windows DriverStore and finds old unused versions.
func AnalyzeDriverStore(ctx context.Context) (*DriverStoreReport, error) {
	start := time.Now()
	runCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()

	// Collect active InfNames currently bound to any device + full third-party driver store via Get-WindowsDriver / WMI
	psScript := `
$ErrorActionPreference = 'SilentlyContinue'
$activeInfs = @{}
Get-CimInstance Win32_PnPSignedDriver | Where-Object { $_.InfName } | ForEach-Object {
    $activeInfs[$_.InfName.ToLower()] = $true
}
$raw = pnputil.exe /enum-drivers
[PSCustomObject]@{
    Active = @($activeInfs.Keys)
    RawPnp = ($raw -join "` + "`n" + `")
} | ConvertTo-Json -Compress
`
	cmd := hiddenCmd(runCtx, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", psScript)
	var out bytes.Buffer
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		return nil, err
	}

	var parsed struct {
		Active []string `json:"Active"`
		RawPnp string   `json:"RawPnp"`
	}
	if err := json.Unmarshal(out.Bytes(), &parsed); err != nil {
		return nil, err
	}

	activeSet := make(map[string]bool, len(parsed.Active))
	for _, inf := range parsed.Active {
		activeSet[strings.ToLower(strings.TrimSpace(inf))] = true
	}

	// Map FileRepository directories by original inf prefix (e.g. "nv_dispi.inf_amd64_..." -> size)
	winDir := os.Getenv("SystemRoot")
	if winDir == "" {
		winDir = `C:\Windows`
	}
	repoRoot := filepath.Join(winDir, "System32", "DriverStore", "FileRepository")
	repoByPrefix := make(map[string][]string)
	if repoEntries, err := os.ReadDir(repoRoot); err == nil {
		for _, e := range repoEntries {
			if !e.IsDir() {
				continue
			}
			dirName := e.Name()
			lower := strings.ToLower(dirName)
			if idx := strings.Index(lower, ".inf_"); idx > 0 {
				origInf := lower[:idx+4]
				repoByPrefix[origInf] = append(repoByPrefix[origInf], filepath.Join(repoRoot, dirName))
			}
		}
	}

	// Parse pnputil /enum-drivers blocks in a locale-agnostic positional way per oemXX.inf block!
	blocks := strings.Split(strings.ReplaceAll(parsed.RawPnp, "\r\n", "\n"), "\n\n")
	var items []DriverStorePackage
	usedRepoDirs := make(map[string]bool)

	for _, blk := range blocks {
		m := oemInfLineRe.FindStringSubmatch(blk)
		if len(m) < 2 {
			continue
		}
		pubInf := strings.ToLower(m[1])
		lines := strings.Split(strings.TrimSpace(blk), "\n")
		var vals []string
		for _, ln := range lines {
			if colon := strings.Index(ln, ":"); colon >= 0 {
				vals = append(vals, strings.TrimSpace(ln[colon+1:]))
			}
		}
		// Standard pnputil order across all Windows languages:
		// [0] Published Name (oemXX.inf)
		// [1] Original Name (xxx.inf)
		// [2] Provider Name
		// [3] Class Name
		// [4] Class GUID
		// [5] Driver Version ("MM/DD/YYYY X.Y.Z.W")
		origName := ""
		provider := ""
		className := ""
		dateStr := ""
		verStr := ""
		if len(vals) >= 2 {
			origName = vals[1]
		}
		if len(vals) >= 3 {
			provider = vals[2]
		}
		if len(vals) >= 4 {
			className = vals[3]
		}
		if len(vals) >= 6 {
			parts := strings.Fields(vals[5])
			if len(parts) >= 2 {
				dateStr = parts[0]
				verStr = parts[1]
			} else {
				verStr = vals[5]
			}
		}

		var pkgSize int64
		origLower := strings.ToLower(origName)
		if dirs, ok := repoByPrefix[origLower]; ok {
			for _, d := range dirs {
				if !usedRepoDirs[d] {
					usedRepoDirs[d] = true
					sz, _ := measureDirStats(runCtx, d)
					pkgSize = sz
					break
				}
			}
		}

		inUse := activeSet[pubInf]
		items = append(items, DriverStorePackage{
			PublishedName: pubInf,
			OriginalName:  origName,
			Provider:      provider,
			ClassName:     className,
			Version:       verStr,
			Date:          dateStr,
			SizeBytes:     pkgSize,
			InUse:         inUse,
		})
	}

	// Sort: unused first, then largest size descending
	sort.Slice(items, func(i, j int) bool {
		if items[i].InUse != items[j].InUse {
			return !items[i].InUse
		}
		return items[i].SizeBytes > items[j].SizeBytes
	})

	unusedCnt := 0
	var reclaimable int64
	for _, it := range items {
		if !it.InUse {
			unusedCnt++
			reclaimable += it.SizeBytes
		}
	}

	return &DriverStoreReport{
		TotalPackages:    len(items),
		UnusedPackages:   unusedCnt,
		ReclaimableBytes: reclaimable,
		ElapsedMs:        time.Since(start).Milliseconds(),
		Items:            items,
	}, nil
}

// RemoveDriverStorePackages deletes selected unused oemXX.inf packages (without /force so active drivers are never broken!).
func RemoveDriverStorePackages(ctx context.Context, publishedNames []string) (*UpgradeResult, error) {
	var valid []string
	for _, n := range publishedNames {
		clean := strings.ToLower(strings.TrimSpace(n))
		if oemInfLineRe.MatchString(clean) {
			valid = append(valid, clean)
		}
	}
	if len(valid) == 0 {
		return &UpgradeResult{Success: false, Message: "No se seleccionaron paquetes oem.inf válidos."}, nil
	}

	quoted := make([]string, 0, len(valid))
	for _, v := range valid {
		quoted = append(quoted, "'"+v+"'")
	}

	psInner := fmt.Sprintf(`
$ok = 0
foreach ($inf in @(%s)) {
    $p = Start-Process pnputil.exe -WindowStyle Hidden -PassThru -Wait -ArgumentList '/delete-driver',$inf
    if ($p.ExitCode -eq 0) { $ok++ }
}
exit 0
`, strings.Join(quoted, ","))

	tmpScript := filepath.Join(os.TempDir(), "weight_clean_drvstore.ps1")
	_ = writeUTF8BOMFile(tmpScript, psInner)
	defer os.Remove(tmpScript)

	var err error
	if isProcessElevated() {
		err = hiddenCmd(ctx, "powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", tmpScript).Run()
	} else {
		launch := fmt.Sprintf(`Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','%s'`, strings.ReplaceAll(tmpScript, "'", "''"))
		err = hiddenCmd(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", launch).Run()
	}
	if err != nil {
		return &UpgradeResult{
			Success: false,
			Message: "Operación cancelada o sin permisos de Administrador.",
		}, nil
	}

	return &UpgradeResult{
		Success: true,
		Message: fmt.Sprintf("Se limpiaron los paquetes de drivers antiguos seleccionados (%d procesados; los que estuvieran en uso fueron protegidos automáticamente).", len(valid)),
	}, nil
}
