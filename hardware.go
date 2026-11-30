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
	"strings"
	"time"
)

// CPUInfo holds detailed processor specifications.
type CPUInfo struct {
	Name          string `json:"name"`
	Manufacturer  string `json:"manufacturer"`
	Socket        string `json:"socket"`
	Cores         int    `json:"cores"`
	Threads       int    `json:"threads"`
	CurrentClock  int    `json:"currentClockMHz"`
	MaxClockMHz   int    `json:"maxClockMHz"`
	L2CacheKB     int    `json:"l2CacheKB"`
	L3CacheKB     int    `json:"l3CacheKB"`
	LoadPercent   int    `json:"loadPercent"`
	VendorURL     string `json:"vendorUrl"`
	VendorLabel   string `json:"vendorLabel"`
}

// GPUInfo holds detailed graphics adapter specifications.
type GPUInfo struct {
	Name          string `json:"name"`
	Processor     string `json:"processor"`
	AdapterRAM    int64  `json:"adapterRam"`
	Resolution    string `json:"resolution"`
	RefreshRate   int    `json:"refreshRate"`
	TempC         int    `json:"tempC"`
	DriverVersion string `json:"driverVersion"`
	DriverDate    string `json:"driverDate"`
	VendorURL     string `json:"vendorUrl"`
	VendorLabel   string `json:"vendorLabel"`
}

// RAMStick holds detailed memory module info.
type RAMStick struct {
	Capacity      int64  `json:"capacity"`
	SpeedMHz      int    `json:"speedMHz"`
	MemType       string `json:"memType"`
	VoltageMV     int    `json:"voltageMV"`
	Manufacturer  string `json:"manufacturer"`
	PartNumber    string `json:"partNumber"`
	Slot          string `json:"slot"`
}

// MotherboardInfo holds motherboard and BIOS metadata.
type MotherboardInfo struct {
	Manufacturer string `json:"manufacturer"`
	Product      string `json:"product"`
	Version      string `json:"version"`
	Serial       string `json:"serial"`
	BIOSVendor   string `json:"biosVendor"`
	BIOSVersion  string `json:"biosVersion"`
	BIOSDate     string `json:"biosDate"`
	VendorURL    string `json:"vendorUrl"`
	VendorLabel  string `json:"vendorLabel"`
}

// DiskHardwareInfo holds detailed physical storage device info.
type DiskHardwareInfo struct {
	Model         string `json:"model"`
	Size          int64  `json:"size"`
	InterfaceType string `json:"interfaceType"`
	MediaType     string `json:"mediaType"`
	HealthStatus  string `json:"healthStatus"`
	TempC         int    `json:"tempC"`
	WearPercent   int    `json:"wearPercent"`
	PowerOnHours  int    `json:"powerOnHours"`
	Firmware      string `json:"firmware"`
	Serial        string `json:"serial"`
}

// NetHardwareInfo holds detailed network adapter info.
type NetHardwareInfo struct {
	Name         string `json:"name"`
	Manufacturer string `json:"manufacturer"`
	MACAddress   string `json:"macAddress"`
	SpeedMbps    int64  `json:"speedMbps"`
	IPv4         string `json:"ipv4"`
	Status       string `json:"status"`
	VendorURL    string `json:"vendorUrl"`
	VendorLabel  string `json:"vendorLabel"`
}

// AudioHardwareInfo holds sound device info.
type AudioHardwareInfo struct {
	Name         string `json:"name"`
	Manufacturer string `json:"manufacturer"`
	Status       string `json:"status"`
}

// BatteryInfo holds laptop battery telemetry & health if present.
type BatteryInfo struct {
	Present       bool   `json:"present"`
	ChargePercent int    `json:"chargePercent"`
	HealthPercent int    `json:"healthPercent"`
	DesignMWh     int64  `json:"designMWh"`
	FullChargeMWh int64  `json:"fullChargeMWh"`
	Status        string `json:"status"`
}

// ManufacturerUpdater represents an official OEM/vendor driver tool matched to this PC's hardware.
type ManufacturerUpdater struct {
	Vendor      string `json:"vendor"`
	ToolName    string `json:"toolName"`
	Description string `json:"description"`
	WingetID    string `json:"wingetId"` // empty if direct web download only
	OfficialURL string `json:"officialUrl"`
	MatchedFor  string `json:"matchedFor"`
	IsInstalled bool   `json:"isInstalled"`
	LaunchCmd   string `json:"launchCmd"`
}

// SystemHardwareReport is the comprehensive hardware specification payload.
type SystemHardwareReport struct {
	ComputerName string                `json:"computerName"`
	SystemVendor string                `json:"systemVendor"`
	SystemModel  string                `json:"systemModel"`
	SystemSerial string                `json:"systemSerial"`
	SystemURL    string                `json:"systemUrl"`
	OSName       string                `json:"osName"`
	OSVersion    string                `json:"osVersion"`
	OSBuild      string                `json:"osBuild"`
	OSArch       string                `json:"osArch"`
	UptimeLabel  string                `json:"uptimeLabel"`
	TotalRAM     int64                 `json:"totalRam"`
	FreeRAM      int64                 `json:"freeRam"`
	UsedRAM      int64                 `json:"usedRam"`
	RAMSlots     int                   `json:"ramSlots"`
	Battery      BatteryInfo           `json:"battery"`
	CPU          CPUInfo               `json:"cpu"`
	GPUs         []GPUInfo             `json:"gpus"`
	RAMSticks    []RAMStick            `json:"ramSticks"`
	Motherboard  MotherboardInfo       `json:"motherboard"`
	Disks        []DiskHardwareInfo    `json:"disks"`
	Network      []NetHardwareInfo     `json:"network"`
	Audio        []AudioHardwareInfo   `json:"audio"`
	Updaters     []ManufacturerUpdater `json:"updaters"`
	ElapsedMs    int64                 `json:"elapsedMs"`
}

// resolveManufacturerDriverURL maps a hardware manufacturer / device name to its official driver portal.
func resolveManufacturerDriverURL(manufacturer, deviceName string) (string, string) {
	haystack := strings.ToLower(manufacturer + " " + deviceName)

	switch {
	case strings.Contains(haystack, "nvidia") || strings.Contains(haystack, "geforce") || strings.Contains(haystack, "rtx") || strings.Contains(haystack, "gtx"):
		return "https://www.nvidia.com/es-la/drivers/", "NVIDIA Oficial"
	case strings.Contains(haystack, "amd") || strings.Contains(haystack, "radeon") || strings.Contains(haystack, "ryzen") || strings.Contains(haystack, "advanced micro"):
		return "https://www.amd.com/es/support/download/drivers.html", "AMD Oficial"
	case strings.Contains(haystack, "intel"):
		return "https://www.intel.la/content/www/xl/es/support/detect.html", "Intel Oficial"
	case strings.Contains(haystack, "realtek"):
		return "https://www.realtek.com/Download/Index?cate_id=193", "Realtek Oficial"
	case strings.Contains(haystack, "qualcomm") || strings.Contains(haystack, "atheros"):
		return "https://www.qualcomm.com/support", "Qualcomm Oficial"
	case strings.Contains(haystack, "mediatek"):
		return "https://www.mediatek.com/products", "MediaTek Oficial"
	case strings.Contains(haystack, "asus") || strings.Contains(haystack, "asustek") || strings.Contains(haystack, "rog"):
		return "https://www.asus.com/support/download-center/", "ASUS Oficial"
	case strings.Contains(haystack, "msi") || strings.Contains(haystack, "micro-star"):
		return "https://www.msi.com/support/download", "MSI Oficial"
	case strings.Contains(haystack, "gigabyte") || strings.Contains(haystack, "aorus"):
		return "https://www.gigabyte.com/Support", "Gigabyte Oficial"
	case strings.Contains(haystack, "asrock"):
		return "https://www.asrock.com/support/index.asp", "ASRock Oficial"
	case strings.Contains(haystack, "lenovo"):
		return "https://pcsupport.lenovo.com/drivers-software", "Lenovo Oficial"
	case strings.Contains(haystack, "dell") || strings.Contains(haystack, "alienware"):
		return "https://www.dell.com/support/home/drivers", "Dell Oficial"
	case strings.Contains(haystack, "hewlett-packard") || strings.Contains(haystack, "hp inc") || strings.HasPrefix(strings.ToLower(strings.TrimSpace(manufacturer)), "hp"):
		return "https://support.hp.com/drivers", "HP Oficial"
	case strings.Contains(haystack, "acer"):
		return "https://www.acer.com/support/drivers-and-manuals", "Acer Oficial"
	case strings.Contains(haystack, "samsung"):
		return "https://www.samsung.com/support/", "Samsung Oficial"
	case strings.Contains(haystack, "logitech"):
		return "https://support.logi.com/", "Logitech Oficial"
	case strings.Contains(haystack, "razer"):
		return "https://mysupport.razer.com/", "Razer Oficial"
	case strings.Contains(haystack, "corsair"):
		return "https://www.corsair.com/downloads", "Corsair Oficial"
	case strings.Contains(haystack, "broadcom"):
		return "https://www.broadcom.com/support/download-search", "Broadcom Oficial"
	case strings.Contains(haystack, "microsoft"):
		return "", ""
	default:
		q := strings.TrimSpace(manufacturer)
		if q == "" || strings.EqualFold(q, "(standard system devices)") || strings.EqualFold(q, "(dispositivos estándar del sistema)") {
			return "", ""
		}
		return "https://www.google.com/search?q=" + url.QueryEscape(q+" "+deviceName+" official driver download"), "Buscar oficial"
	}
}

// buildManufacturerUpdaters matches the user's actual hardware to official OEM/vendor driver updaters
// and detects whether each official tool is already installed locally.
func buildManufacturerUpdaters(rep *SystemHardwareReport) []ManufacturerUpdater {
	var list []ManufacturerUpdater
	added := make(map[string]bool)

	// Fast <10ms registry check of installed app names to detect already-installed OEM assistants
	var installedNames []string
	if appsRes, err := ListInstalledApps(context.Background()); err == nil && appsRes != nil {
		for _, a := range appsRes.Items {
			installedNames = append(installedNames, strings.ToLower(a.Name))
		}
	}
	hasInstalledKeyword := func(keywords ...string) bool {
		for _, appName := range installedNames {
			for _, kw := range keywords {
				if strings.Contains(appName, kw) {
					return true
				}
			}
		}
		return false
	}
	firstExistingExe := func(paths ...string) string {
		for _, p := range paths {
			if st, err := os.Stat(p); err == nil && !st.IsDir() {
				return p
			}
		}
		return ""
	}

	add := func(key string, u ManufacturerUpdater) {
		if added[key] {
			return
		}
		added[key] = true
		list = append(list, u)
	}

	allText := strings.ToLower(
		rep.SystemVendor + " " + rep.SystemModel + " " +
			rep.Motherboard.Manufacturer + " " + rep.Motherboard.Product + " " +
			rep.CPU.Manufacturer + " " + rep.CPU.Name,
	)
	for _, g := range rep.GPUs {
		allText += " " + strings.ToLower(g.Name+" "+g.Processor)
	}
	for _, n := range rep.Network {
		allText += " " + strings.ToLower(n.Name+" "+n.Manufacturer)
	}

	if strings.Contains(allText, "nvidia") || strings.Contains(allText, "geforce") || strings.Contains(allText, "rtx") || strings.Contains(allText, "gtx") {
		nvExe := firstExistingExe(
			`C:\Program Files\NVIDIA Corporation\NVIDIA app\CEF\NVIDIA app.exe`,
			`C:\Program Files\NVIDIA Corporation\NVIDIA GeForce Experience\NVIDIA GeForce Experience.exe`,
		)
		add("nvidia", ManufacturerUpdater{
			Vendor:      "NVIDIA",
			ToolName:    "NVIDIA App",
			Description: "Descarga e instala automáticamente los últimos drivers oficiales GeForce Game Ready / Studio directo de NVIDIA.",
			WingetID:    "Nvidia.NvidiaApp",
			OfficialURL: "https://www.nvidia.com/es-la/drivers/",
			MatchedFor:  "Tarjeta gráfica NVIDIA",
			IsInstalled: nvExe != "" || hasInstalledKeyword("nvidia app", "geforce experience"),
			LaunchCmd:   nvExe,
		})
	}
	if strings.Contains(allText, "amd") || strings.Contains(allText, "radeon") || strings.Contains(allText, "ryzen") {
		amdExe := firstExistingExe(`C:\Program Files\AMD\CNext\CNext\RadeonSoftware.exe`)
		add("amd", ManufacturerUpdater{
			Vendor:      "AMD",
			ToolName:    "AMD Software: Adrenalin / Auto-Detect",
			Description: "Herramienta oficial de AMD para detectar e instalar drivers gráficos Radeon y Chipset Ryzen.",
			WingetID:    "",
			OfficialURL: "https://www.amd.com/es/support/download/drivers.html",
			MatchedFor:  "Procesador / Gráficos AMD",
			IsInstalled: amdExe != "" || hasInstalledKeyword("amd software", "amd chipset"),
			LaunchCmd:   amdExe,
		})
	}
	if strings.Contains(allText, "intel") {
		dsaExe := firstExistingExe(`C:\Program Files (x86)\Intel\Driver and Support Assistant\DSATray.exe`)
		dsaInstalled := dsaExe != "" || hasInstalledKeyword("intel driver & support assistant", "asistente del controlador y asistencia técnica de intel")
		launchDSA := ""
		if dsaInstalled {
			launchDSA = "https://www.intel.la/content/www/xl/es/support/detect.html"
		}
		add("intel", ManufacturerUpdater{
			Vendor:      "Intel",
			ToolName:    "Intel Driver & Support Assistant",
			Description: "Escanea e instala drivers oficiales directo de Intel (Gráficos Arc/Iris, Wi-Fi, Bluetooth y Chipset).",
			WingetID:    "Intel.IntelDriverAndSupportAssistant",
			OfficialURL: "https://www.intel.la/content/www/xl/es/support/detect.html",
			MatchedFor:  "CPU / Red / Gráficos Intel",
			IsInstalled: dsaInstalled,
			LaunchCmd:   launchDSA,
		})
	}
	if strings.Contains(allText, "lenovo") {
		lenExe := firstExistingExe(`C:\Program Files (x86)\Lenovo\System Update\tvsu.exe`)
		add("lenovo", ManufacturerUpdater{
			Vendor:      "Lenovo",
			ToolName:    "Lenovo System Update",
			Description: "Descarga drivers, firmware y BIOS oficiales certificados por Lenovo para tu modelo exacto.",
			WingetID:    "Lenovo.SystemUpdate",
			OfficialURL: "https://pcsupport.lenovo.com/drivers-software",
			MatchedFor:  rep.SystemModel,
			IsInstalled: lenExe != "" || hasInstalledKeyword("lenovo system update", "lenovo vantage"),
			LaunchCmd:   lenExe,
		})
	}
	if strings.Contains(allText, "dell") || strings.Contains(allText, "alienware") {
		dellExe := firstExistingExe(
			`C:\Program Files\Dell\CommandUpdate\DellCommandUpdate.exe`,
			`C:\Program Files (x86)\Dell\CommandUpdate\DellCommandUpdate.exe`,
		)
		add("dell", ManufacturerUpdater{
			Vendor:      "Dell",
			ToolName:    "Dell Command | Update",
			Description: "Actualiza drivers, chipset y BIOS oficiales directo desde los servidores de ingeniería de Dell.",
			WingetID:    "Dell.CommandUpdate",
			OfficialURL: "https://www.dell.com/support/home/drivers",
			MatchedFor:  rep.SystemModel,
			IsInstalled: dellExe != "" || hasInstalledKeyword("dell command", "supportassist"),
			LaunchCmd:   dellExe,
		})
	}
	if strings.Contains(allText, "hewlett-packard") || strings.Contains(allText, "hp inc") || strings.HasPrefix(strings.ToLower(rep.SystemVendor), "hp") {
		add("hp", ManufacturerUpdater{
			Vendor:      "HP",
			ToolName:    "HP Support Assistant",
			Description: "Detecta e instala drivers y BIOS oficiales de HP para tu notebook o PC.",
			WingetID:    "HP.SupportAssistant",
			OfficialURL: "https://support.hp.com/drivers",
			MatchedFor:  rep.SystemModel,
			IsInstalled: hasInstalledKeyword("hp support assistant"),
		})
	}
	if strings.Contains(allText, "asus") || strings.Contains(allText, "asustek") {
		add("asus", ManufacturerUpdater{
			Vendor:      "ASUS",
			ToolName:    "Centro de descargas ASUS",
			Description: "Drivers oficiales de placa madre, chipset, audio y BIOS de ASUS.",
			OfficialURL: "https://www.asus.com/support/download-center/",
			MatchedFor:  strings.TrimSpace(rep.Motherboard.Product),
		})
	}
	if strings.Contains(allText, "msi") || strings.Contains(allText, "micro-star") {
		add("msi", ManufacturerUpdater{
			Vendor:      "MSI",
			ToolName:    "Soporte oficial MSI",
			Description: "Drivers oficiales de placa madre, chipset y BIOS de MSI.",
			OfficialURL: "https://www.msi.com/support/download",
			MatchedFor:  strings.TrimSpace(rep.Motherboard.Product),
		})
	}
	if strings.Contains(allText, "gigabyte") || strings.Contains(allText, "aorus") {
		add("gigabyte", ManufacturerUpdater{
			Vendor:      "Gigabyte",
			ToolName:    "Soporte oficial Gigabyte",
			Description: "Drivers oficiales de placa madre, chipset y BIOS de Gigabyte.",
			OfficialURL: "https://www.gigabyte.com/Support",
			MatchedFor:  strings.TrimSpace(rep.Motherboard.Product),
		})
	}
	if strings.Contains(allText, "asrock") {
		add("asrock", ManufacturerUpdater{
			Vendor:      "ASRock",
			ToolName:    "Soporte oficial ASRock",
			Description: "Drivers oficiales de placa madre y BIOS de ASRock.",
			OfficialURL: "https://www.asrock.com/support/index.asp",
			MatchedFor:  strings.TrimSpace(rep.Motherboard.Product),
		})
	}
	if strings.Contains(allText, "realtek") {
		add("realtek", ManufacturerUpdater{
			Vendor:      "Realtek",
			ToolName:    "Descargas oficiales Realtek",
			Description: "Drivers oficiales de audio HD y red Ethernet/Wi-Fi Realtek.",
			OfficialURL: "https://www.realtek.com/Download/Index?cate_id=193",
			MatchedFor:  "Audio / Red Realtek",
		})
	}

	return list
}

func decodeSMBIOSMemType(code int) string {
	switch code {
	case 20:
		return "DDR"
	case 21:
		return "DDR2"
	case 24:
		return "DDR3"
	case 26:
		return "DDR4"
	case 30:
		return "LPDDR4"
	case 34:
		return "DDR5"
	case 35:
		return "LPDDR5"
	default:
		return ""
	}
}

func formatUptimeSeconds(secs int64) string {
	if secs <= 0 {
		return ""
	}
	days := secs / 86400
	hours := (secs % 86400) / 3600
	mins := (secs % 3600) / 60
	if days > 0 {
		return fmt.Sprintf("%dd %dh %dm", days, hours, mins)
	}
	if hours > 0 {
		return fmt.Sprintf("%dh %dm", hours, mins)
	}
	return fmt.Sprintf("%dm", mins)
}

type rawHardwarePayload struct {
	ComputerName string `json:"computerName"`
	SystemVendor string `json:"systemVendor"`
	SystemModel  string `json:"systemModel"`
	SystemSerial string `json:"systemSerial"`
	OSName       string `json:"osName"`
	OSVersion    string `json:"osVersion"`
	OSBuild      string `json:"osBuild"`
	OSArch       string `json:"osArch"`
	UptimeSecs   int64  `json:"uptimeSecs"`
	TotalRAM     int64  `json:"totalRam"`
	FreeRAMKB    int64  `json:"freeRamKB"`
	RAMSlots     int    `json:"ramSlots"`
	Battery      *struct {
		Charge        int   `json:"EstimatedChargeRemaining"`
		Status        int   `json:"BatteryStatus"`
		DesignMWh     int64 `json:"DesignMWh"`
		FullChargeMWh int64 `json:"FullChargeMWh"`
	} `json:"battery"`
	CPU struct {
		Name         string `json:"Name"`
		Manufacturer string `json:"Manufacturer"`
		Socket       string `json:"SocketDesignation"`
		Cores        int    `json:"NumberOfCores"`
		Threads      int    `json:"NumberOfLogicalProcessors"`
		CurrentClock int    `json:"CurrentClockSpeed"`
		MaxClockMHz  int    `json:"MaxClockSpeed"`
		L2CacheKB    int    `json:"L2CacheSize"`
		L3CacheKB    int    `json:"L3CacheSize"`
		LoadPercent  int    `json:"LoadPercentage"`
	} `json:"cpu"`
	GPUs      json.RawMessage `json:"gpus"`
	RAMSticks json.RawMessage `json:"ramSticks"`
	Board     struct {
		Manufacturer string `json:"Manufacturer"`
		Product      string `json:"Product"`
		Version      string `json:"Version"`
		Serial       string `json:"SerialNumber"`
	} `json:"board"`
	BIOS struct {
		Vendor  string `json:"Manufacturer"`
		Version string `json:"SMBIOSBIOSVersion"`
		Date    string `json:"ReleaseDate"`
	} `json:"bios"`
	Disks   json.RawMessage `json:"disks"`
	Network json.RawMessage `json:"network"`
	Audio   json.RawMessage `json:"audio"`
}

func decodeOneOrMany[T any](raw json.RawMessage) []T {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || string(trimmed) == "null" {
		return nil
	}
	if trimmed[0] == '[' {
		var list []T
		_ = json.Unmarshal(trimmed, &list)
		return list
	}
	var single T
	if err := json.Unmarshal(trimmed, &single); err == nil {
		return []T{single}
	}
	return nil
}

// GetSystemHardware collects comprehensive hardware specifications via Windows CIM & Registry.
func GetSystemHardware(ctx context.Context) (*SystemHardwareReport, error) {
	start := time.Now()

	runCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()

	psScript := `
$ErrorActionPreference = 'SilentlyContinue'
$cs = Get-CimInstance Win32_ComputerSystem | Select-Object -First 1
$csp = Get-CimInstance Win32_ComputerSystemProduct | Select-Object -First 1
$os = Get-CimInstance Win32_OperatingSystem | Select-Object -First 1
$uptime = 0
if ($os.LastBootUpTime) { $uptime = [int64]((Get-Date) - $os.LastBootUpTime).TotalSeconds }
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1 Name, Manufacturer, SocketDesignation, NumberOfCores, NumberOfLogicalProcessors, CurrentClockSpeed, MaxClockSpeed, L2CacheSize, L3CacheSize, LoadPercentage
$memArr = Get-CimInstance Win32_PhysicalMemoryArray | Select-Object -First 1
$bat = Get-CimInstance Win32_Battery | Select-Object -First 1 EstimatedChargeRemaining, BatteryStatus
if ($bat) {
    $bStatic = Get-CimInstance -Namespace root\wmi -ClassName BatteryStaticData | Select-Object -First 1
    $bFull = Get-CimInstance -Namespace root\wmi -ClassName BatteryFullChargedCapacity | Select-Object -First 1
    $bat = [PSCustomObject]@{
        EstimatedChargeRemaining = [int]$bat.EstimatedChargeRemaining
        BatteryStatus            = [int]$bat.BatteryStatus
        DesignMWh                = [int64]$bStatic.DesignedCapacity
        FullChargeMWh            = [int64]$bFull.FullChargedCapacity
    }
}

# Optional NVIDIA GPU temperatures via nvidia-smi
$nvTemps = @{}
$nvCmd = Get-Command nvidia-smi -ErrorAction SilentlyContinue
if ($nvCmd) {
    (& nvidia-smi --query-gpu=name,temperature.gpu --format=csv,noheader,nounits 2>$null) | ForEach-Object {
        $parts = $_ -split ','
        if ($parts.Length -ge 2) {
            $nvTemps[$parts[0].Trim().ToLower()] = [int]($parts[1].Trim())
        }
    }
}

# Accurate GPU VRAM (>4GB support via registry qwMemorySize)
$regVram = @{}
Get-ItemProperty "HKLM:\SYSTEM\ControlSet001\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\0*" | ForEach-Object {
    if ($_.DriverDesc -and $_.'HardwareInformation.qwMemorySize') {
        $regVram[$_.DriverDesc] = [int64]$_.'HardwareInformation.qwMemorySize'
    }
}
$gpus = Get-CimInstance Win32_VideoController | ForEach-Object {
    $vram = [int64]$_.AdapterRAM
    if ($regVram.ContainsKey($_.Name) -and $regVram[$_.Name] -gt $vram) { $vram = $regVram[$_.Name] }
    $res = ""
    if ($_.CurrentHorizontalResolution -and $_.CurrentVerticalResolution) {
        $res = "$($_.CurrentHorizontalResolution)x$($_.CurrentVerticalResolution)"
    }
    $gTemp = 0
    $gKey = ($_.Name).ToLower()
    foreach ($k in $nvTemps.Keys) {
        if ($gKey -like "*$k*" -or $k -like "*$gKey*") { $gTemp = $nvTemps[$k]; break }
    }
    [PSCustomObject]@{
        Name          = $_.Name
        Processor     = $_.VideoProcessor
        AdapterRAM    = $vram
        Resolution    = $res
        RefreshRate   = [int]$_.CurrentRefreshRate
        TempC         = $gTemp
        DriverVersion = $_.DriverVersion
        DriverDate    = if ($_.DriverDate) { $_.DriverDate.ToString('yyyy-MM-dd') } else { '' }
    }
}

$ram = Get-CimInstance Win32_PhysicalMemory | Select-Object Capacity, Speed, ConfiguredClockSpeed, SMBIOSMemoryType, ConfiguredVoltage, Manufacturer, PartNumber, DeviceLocator
$board = Get-CimInstance Win32_BaseBoard | Select-Object -First 1 Manufacturer, Product, Version, SerialNumber
$bios = Get-CimInstance Win32_BIOS | Select-Object -First 1 Manufacturer, SMBIOSBIOSVersion, @{Name='ReleaseDate';Expression={if($_.ReleaseDate){$_.ReleaseDate.ToString('yyyy-MM-dd')}else{''}}}

# Physical disks with SSD/HDD, HealthStatus & SMART reliability counters (Temperature, Wear, PowerOnHours)
$physMap = @{}
$smartMap = @{}
Get-PhysicalDisk | ForEach-Object {
    $physMap[$_.FriendlyName] = $_
    $rc = $_ | Get-StorageReliabilityCounter
    if ($rc) { $smartMap[$_.FriendlyName] = $rc }
}
$disks = Get-CimInstance Win32_DiskDrive | ForEach-Object {
    $mType = $_.MediaType
    $health = ""
    $fw = $_.FirmwareRevision
    $bus = $_.InterfaceType
    $dTemp = 0
    $dWear = 0
    $dHours = 0
    if ($physMap.ContainsKey($_.Model)) {
        $pd = $physMap[$_.Model]
        if ($pd.MediaType -and $pd.MediaType -ne 'Unspecified') { $mType = [string]$pd.MediaType }
        if ($pd.HealthStatus) { $health = [string]$pd.HealthStatus }
        if ($pd.BusType) { $bus = [string]$pd.BusType }
    }
    if ($smartMap.ContainsKey($_.Model)) {
        $sc = $smartMap[$_.Model]
        if ($sc.Temperature) { $dTemp = [int]$sc.Temperature }
        if ($sc.Wear) { $dWear = [int]$sc.Wear }
        if ($sc.PowerOnHours) { $dHours = [int]$sc.PowerOnHours }
    }
    [PSCustomObject]@{
        Model         = $_.Model
        Size          = [int64]$_.Size
        InterfaceType = $bus
        MediaType     = $mType
        HealthStatus  = $health
        TempC         = $dTemp
        WearPercent   = $dWear
        PowerOnHours  = $dHours
        Firmware      = $fw
        Serial        = $_.SerialNumber
    }
}

$ipMap = @{}
Get-CimInstance Win32_NetworkAdapterConfiguration | Where-Object { $_.IPEnabled -and $_.MACAddress } | ForEach-Object {
    $ipv4 = ($_.IPAddress | Where-Object { $_ -match '^\d+\.\d+\.\d+\.\d+$' } | Select-Object -First 1)
    if ($ipv4) { $ipMap[$_.MACAddress] = $ipv4 }
}
$net = Get-CimInstance Win32_NetworkAdapter | Where-Object { $_.PhysicalAdapter -eq $true -and $_.Name } | ForEach-Object {
    $ip = ""
    if ($_.MACAddress -and $ipMap.ContainsKey($_.MACAddress)) { $ip = $ipMap[$_.MACAddress] }
    $spd = 0
    if ($_.Speed -and $_.Speed -lt 1000000000000) { $spd = [int64]([math]::Round($_.Speed / 1000000)) }
    [PSCustomObject]@{
        Name         = $_.Name
        Manufacturer = $_.Manufacturer
        MACAddress   = $_.MACAddress
        SpeedMbps    = $spd
        IPv4         = $ip
        Status       = if ($_.NetConnectionStatus -eq 2) { 'Conectado' } else { 'Desconectado' }
    }
}

$audio = Get-CimInstance Win32_SoundDevice | Select-Object Name, Manufacturer, Status

[PSCustomObject]@{
    computerName = $cs.Name
    systemVendor = $cs.Manufacturer
    systemModel  = $cs.Model
    systemSerial = $csp.IdentifyingNumber
    osName       = $os.Caption
    osVersion    = $os.Version
    osBuild      = $os.BuildNumber
    osArch       = $os.OSArchitecture
    uptimeSecs   = $uptime
    totalRam     = [int64]$cs.TotalPhysicalMemory
    freeRamKB    = [int64]$os.FreePhysicalMemory
    ramSlots     = [int]$memArr.MemoryDevices
    battery      = $bat
    cpu          = $cpu
    gpus         = $gpus
    ramSticks    = $ram
    board        = $board
    bios         = $bios
    disks        = $disks
    network      = $net
    audio        = $audio
} | ConvertTo-Json -Depth 4 -Compress
`
	cmd := hiddenCmd(runCtx, "powershell", "-NoProfile", "-NonInteractive", "-Command", psScript)
	var out bytes.Buffer
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("error leyendo hardware: %w", err)
	}

	var payload rawHardwarePayload
	if err := json.Unmarshal(bytes.TrimSpace(out.Bytes()), &payload); err != nil {
		return nil, fmt.Errorf("error interpretando datos de hardware: %w", err)
	}

	cpuURL, cpuLabel := resolveManufacturerDriverURL(payload.CPU.Manufacturer, payload.CPU.Name)
	boardURL, boardLabel := resolveManufacturerDriverURL(payload.Board.Manufacturer, payload.Board.Product)
	sysURL, _ := resolveManufacturerDriverURL(payload.SystemVendor, payload.SystemModel)

	type rawGPU struct {
		Name          string `json:"Name"`
		Processor     string `json:"Processor"`
		AdapterRAM    int64  `json:"AdapterRAM"`
		Resolution    string `json:"Resolution"`
		RefreshRate   int    `json:"RefreshRate"`
		TempC         int    `json:"TempC"`
		DriverVersion string `json:"DriverVersion"`
		DriverDate    string `json:"DriverDate"`
	}
	var gpus []GPUInfo
	for _, g := range decodeOneOrMany[rawGPU](payload.GPUs) {
		if strings.TrimSpace(g.Name) == "" {
			continue
		}
		u, lbl := resolveManufacturerDriverURL("", g.Name)
		gpus = append(gpus, GPUInfo{
			Name:          strings.TrimSpace(g.Name),
			Processor:     strings.TrimSpace(g.Processor),
			AdapterRAM:    g.AdapterRAM,
			Resolution:    strings.TrimSpace(g.Resolution),
			RefreshRate:   g.RefreshRate,
			TempC:         g.TempC,
			DriverVersion: strings.TrimSpace(g.DriverVersion),
			DriverDate:    strings.TrimSpace(g.DriverDate),
			VendorURL:     u,
			VendorLabel:   lbl,
		})
	}

	type rawRAM struct {
		Capacity             int64  `json:"Capacity"`
		Speed                int    `json:"Speed"`
		ConfiguredClockSpeed int    `json:"ConfiguredClockSpeed"`
		SMBIOSMemoryType     int    `json:"SMBIOSMemoryType"`
		ConfiguredVoltage    int    `json:"ConfiguredVoltage"`
		Manufacturer         string `json:"Manufacturer"`
		PartNumber           string `json:"PartNumber"`
		DeviceLocator        string `json:"DeviceLocator"`
	}
	var ramSticks []RAMStick
	var ramSum int64
	for _, r := range decodeOneOrMany[rawRAM](payload.RAMSticks) {
		ramSum += r.Capacity
		spd := r.ConfiguredClockSpeed
		if spd <= 0 {
			spd = r.Speed
		}
		ramSticks = append(ramSticks, RAMStick{
			Capacity:     r.Capacity,
			SpeedMHz:     spd,
			MemType:      decodeSMBIOSMemType(r.SMBIOSMemoryType),
			VoltageMV:    r.ConfiguredVoltage,
			Manufacturer: strings.TrimSpace(r.Manufacturer),
			PartNumber:   strings.TrimSpace(r.PartNumber),
			Slot:         strings.TrimSpace(r.DeviceLocator),
		})
	}
	totalRAM := payload.TotalRAM
	if ramSum > totalRAM {
		totalRAM = ramSum
	}
	freeRAM := payload.FreeRAMKB * 1024
	usedRAM := int64(0)
	if totalRAM > freeRAM {
		usedRAM = totalRAM - freeRAM
	}

	type rawDisk struct {
		Model         string `json:"Model"`
		Size          int64  `json:"Size"`
		InterfaceType string `json:"InterfaceType"`
		MediaType     string `json:"MediaType"`
		HealthStatus  string `json:"HealthStatus"`
		TempC         int    `json:"TempC"`
		WearPercent   int    `json:"WearPercent"`
		PowerOnHours  int    `json:"PowerOnHours"`
		Firmware      string `json:"Firmware"`
		Serial        string `json:"Serial"`
	}
	var disks []DiskHardwareInfo
	for _, d := range decodeOneOrMany[rawDisk](payload.Disks) {
		if strings.TrimSpace(d.Model) == "" {
			continue
		}
		health := strings.TrimSpace(d.HealthStatus)
		if strings.EqualFold(health, "Healthy") {
			health = "Saludable"
		}
		disks = append(disks, DiskHardwareInfo{
			Model:         strings.TrimSpace(d.Model),
			Size:          d.Size,
			InterfaceType: strings.TrimSpace(d.InterfaceType),
			MediaType:     strings.TrimSpace(d.MediaType),
			HealthStatus:  health,
			TempC:         d.TempC,
			WearPercent:   d.WearPercent,
			PowerOnHours:  d.PowerOnHours,
			Firmware:      strings.TrimSpace(d.Firmware),
			Serial:        strings.TrimSpace(d.Serial),
		})
	}

	type rawNet struct {
		Name         string `json:"Name"`
		Manufacturer string `json:"Manufacturer"`
		MACAddress   string `json:"MACAddress"`
		SpeedMbps    int64  `json:"SpeedMbps"`
		IPv4         string `json:"IPv4"`
		Status       string `json:"Status"`
	}
	var netList []NetHardwareInfo
	seenNet := make(map[string]bool)
	for _, n := range decodeOneOrMany[rawNet](payload.Network) {
		name := strings.TrimSpace(n.Name)
		if name == "" || seenNet[strings.ToLower(name)] {
			continue
		}
		seenNet[strings.ToLower(name)] = true
		u, lbl := resolveManufacturerDriverURL(n.Manufacturer, name)
		netList = append(netList, NetHardwareInfo{
			Name:         name,
			Manufacturer: strings.TrimSpace(n.Manufacturer),
			MACAddress:   strings.TrimSpace(n.MACAddress),
			SpeedMbps:    n.SpeedMbps,
			IPv4:         strings.TrimSpace(n.IPv4),
			Status:       n.Status,
			VendorURL:    u,
			VendorLabel:  lbl,
		})
	}

	type rawAudio struct {
		Name         string `json:"Name"`
		Manufacturer string `json:"Manufacturer"`
		Status       string `json:"Status"`
	}
	var audioList []AudioHardwareInfo
	for _, a := range decodeOneOrMany[rawAudio](payload.Audio) {
		name := strings.TrimSpace(a.Name)
		if name == "" {
			continue
		}
		audioList = append(audioList, AudioHardwareInfo{
			Name:         name,
			Manufacturer: strings.TrimSpace(a.Manufacturer),
			Status:       strings.TrimSpace(a.Status),
		})
	}

	var bat BatteryInfo
	if payload.Battery != nil {
		bat.Present = true
		bat.ChargePercent = payload.Battery.Charge
		bat.DesignMWh = payload.Battery.DesignMWh
		bat.FullChargeMWh = payload.Battery.FullChargeMWh
		if bat.DesignMWh > 0 && bat.FullChargeMWh > 0 {
			hp := int((float64(bat.FullChargeMWh) / float64(bat.DesignMWh)) * 100)
			if hp > 100 {
				hp = 100
			}
			bat.HealthPercent = hp
		}
		switch payload.Battery.Status {
		case 2, 6, 7, 8, 9:
			bat.Status = "Cargando / Conectada"
		default:
			bat.Status = "En batería"
		}
	}

	report := &SystemHardwareReport{
		ComputerName: strings.TrimSpace(payload.ComputerName),
		SystemVendor: strings.TrimSpace(payload.SystemVendor),
		SystemModel:  strings.TrimSpace(payload.SystemModel),
		SystemSerial: strings.TrimSpace(payload.SystemSerial),
		SystemURL:    sysURL,
		OSName:       strings.TrimSpace(payload.OSName),
		OSVersion:    strings.TrimSpace(payload.OSVersion),
		OSBuild:      strings.TrimSpace(payload.OSBuild),
		OSArch:       strings.TrimSpace(payload.OSArch),
		UptimeLabel:  formatUptimeSeconds(payload.UptimeSecs),
		TotalRAM:     totalRAM,
		FreeRAM:      freeRAM,
		UsedRAM:      usedRAM,
		RAMSlots:     payload.RAMSlots,
		Battery:      bat,
		CPU: CPUInfo{
			Name:         strings.TrimSpace(payload.CPU.Name),
			Manufacturer: strings.TrimSpace(payload.CPU.Manufacturer),
			Socket:       strings.TrimSpace(payload.CPU.Socket),
			Cores:        payload.CPU.Cores,
			Threads:      payload.CPU.Threads,
			CurrentClock: payload.CPU.CurrentClock,
			MaxClockMHz:  payload.CPU.MaxClockMHz,
			L2CacheKB:    payload.CPU.L2CacheKB,
			L3CacheKB:    payload.CPU.L3CacheKB,
			LoadPercent:  payload.CPU.LoadPercent,
			VendorURL:    cpuURL,
			VendorLabel:  cpuLabel,
		},
		GPUs:      gpus,
		RAMSticks: ramSticks,
		Motherboard: MotherboardInfo{
			Manufacturer: strings.TrimSpace(payload.Board.Manufacturer),
			Product:      strings.TrimSpace(payload.Board.Product),
			Version:      strings.TrimSpace(payload.Board.Version),
			Serial:       strings.TrimSpace(payload.Board.Serial),
			BIOSVendor:   strings.TrimSpace(payload.BIOS.Vendor),
			BIOSVersion:  strings.TrimSpace(payload.BIOS.Version),
			BIOSDate:     strings.TrimSpace(payload.BIOS.Date),
			VendorURL:    boardURL,
			VendorLabel:  boardLabel,
		},
		Disks:     disks,
		Network:   netList,
		Audio:     audioList,
		ElapsedMs: time.Since(start).Milliseconds(),
	}

	report.Updaters = buildManufacturerUpdaters(report)
	return report, nil
}

// OpenURLInBrowser opens an official manufacturer URL in the user's default browser.
func OpenURLInBrowser(rawURL string) error {
	if !strings.HasPrefix(rawURL, "https://") && !strings.HasPrefix(rawURL, "http://") {
		return fmt.Errorf("URL inválida")
	}
	return exec.Command("cmd", "/c", "start", "", rawURL).Start()
}
