//go:build windows

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os/exec"
	"sort"
	"strings"
	"time"
)

// StartupItem represents an application configured to run at Windows login.
type StartupItem struct {
	Name    string `json:"name"`
	Command string `json:"command"`
	Scope   string `json:"scope"`   // "HKCU" | "HKLM"
	Enabled bool   `json:"enabled"`
	Icon    string `json:"icon"`
}

// StartupListResult holds all detected startup items.
type StartupListResult struct {
	TotalCount   int           `json:"totalCount"`
	EnabledCount int           `json:"enabledCount"`
	ElapsedMs    int64         `json:"elapsedMs"`
	Items        []StartupItem `json:"items"`
}

// ListStartupItems reads HKCU and HKLM Run keys along with Windows StartupApproved state and icons.
func ListStartupItems(ctx context.Context) (*StartupListResult, error) {
	start := time.Now()

	runCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()

	psScript := `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Drawing
$iconCache = @{}

function Get-CmdIcon([string]$cmdStr) {
    $exe = ""
    if ($cmdStr -match '^"([^"]+\.exe)"') { $exe = $matches[1] }
    elseif ($cmdStr -match '^([^\s]+\.exe)') { $exe = $matches[1] }
    if (-not $exe) { return "" }
    $expanded = [Environment]::ExpandEnvironmentVariables($exe)
    if (-not (Test-Path -LiteralPath $expanded -PathType Leaf)) { return "" }
    $k = $expanded.ToLowerInvariant()
    if ($iconCache.ContainsKey($k)) { return $iconCache[$k] }
    $uri = ""
    try {
        $ic = [System.Drawing.Icon]::ExtractAssociatedIcon($expanded)
        if ($ic) {
            $bmp = $ic.ToBitmap()
            $ms = New-Object System.IO.MemoryStream
            $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
            $uri = "data:image/png;base64," + [Convert]::ToBase64String($ms.ToArray())
            $ms.Dispose(); $bmp.Dispose(); $ic.Dispose()
        }
    } catch {}
    $iconCache[$k] = $uri
    return $uri
}

function Read-RunScope([string]$scope, [string]$runPath, [string]$approvedPath) {
    $out = @()
    $runKey = Get-ItemProperty -Path $runPath
    if (-not $runKey) { return $out }
    $approvedKey = Get-ItemProperty -Path $approvedPath
    foreach ($p in $runKey.PSObject.Properties) {
        if ($p.Name -in @('PSPath','PSParentPath','PSChildName','PSDrive','PSProvider')) { continue }
        $enabled = $true
        if ($approvedKey -and $approvedKey.PSObject.Properties[$p.Name]) {
            $bytes = $approvedKey.$($p.Name)
            if ($bytes -is [byte[]] -and $bytes.Length -ge 1) {
                # Odd first byte (e.g. 0x03) means disabled in Windows StartupApproved
                if (($bytes[0] -band 1) -eq 1) { $enabled = $false }
            }
        }
        $out += [PSCustomObject]@{
            name    = $p.Name
            command = [string]$p.Value
            scope   = $scope
            enabled = $enabled
            icon    = Get-CmdIcon ([string]$p.Value)
        }
    }
    return $out
}

$all = @()
$all += Read-RunScope 'HKCU' 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run'
$all += Read-RunScope 'HKLM' 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run' 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run'
$all | ConvertTo-Json -Compress
`
	cmd := hiddenCmd(runCtx, "powershell", "-NoProfile", "-NonInteractive", "-Command", psScript)
	var out bytes.Buffer
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("error leyendo inicio de Windows: %w", err)
	}

	raw := bytes.TrimSpace(out.Bytes())
	if len(raw) == 0 || string(raw) == "null" {
		return &StartupListResult{
			ElapsedMs: time.Since(start).Milliseconds(),
			Items:     []StartupItem{},
		}, nil
	}

	var items []StartupItem
	if raw[0] == '[' {
		if err := json.Unmarshal(raw, &items); err != nil {
			return nil, err
		}
	} else {
		var single StartupItem
		if err := json.Unmarshal(raw, &single); err == nil && single.Name != "" {
			items = append(items, single)
		}
	}

	enabledCount := 0
	for _, it := range items {
		if it.Enabled {
			enabledCount++
		}
	}

	sort.Slice(items, func(i, j int) bool {
		if items[i].Enabled != items[j].Enabled {
			return items[i].Enabled
		}
		return strings.ToLower(items[i].Name) < strings.ToLower(items[j].Name)
	})

	return &StartupListResult{
		TotalCount:   len(items),
		EnabledCount: enabledCount,
		ElapsedMs:    time.Since(start).Milliseconds(),
		Items:        items,
	}, nil
}

// SetStartupItemEnabled toggles a startup item's native Windows StartupApproved state.
func SetStartupItemEnabled(ctx context.Context, name, scope string, enabled bool) (*UpgradeResult, error) {
	if strings.TrimSpace(name) == "" {
		return &UpgradeResult{Success: false, Message: "Nombre inválido"}, nil
	}
	regPath := `HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run`
	needsAdmin := false
	if strings.EqualFold(scope, "HKLM") {
		regPath = `HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run`
		needsAdmin = true
	}

	firstByte := "0x03" // Disabled
	if enabled {
		firstByte = "0x02" // Enabled
	}
	safeName := strings.ReplaceAll(name, "'", "''")
	psBody := fmt.Sprintf(`
if (-not (Test-Path '%s')) { New-Item -Path '%s' -Force | Out-Null }
[byte[]]$val = %s,0,0,0,0,0,0,0,0,0,0,0
Set-ItemProperty -Path '%s' -Name '%s' -Value $val -Type Binary
`, regPath, regPath, firstByte, regPath, safeName)

	runCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()

	var cmd *exec.Cmd
	if needsAdmin {
		scriptPath := fmt.Sprintf(`%s\weight_startup_toggle.ps1`, strings.TrimRight(getTempDir(), `\`))
		if err := writeUTF8File(scriptPath, psBody); err != nil {
			return &UpgradeResult{Success: false, Message: err.Error()}, nil
		}
		launch := fmt.Sprintf(`Start-Process powershell -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','%s'`, strings.ReplaceAll(scriptPath, "'", "''"))
		cmd = hiddenCmd(runCtx, "powershell", "-NoProfile", "-NonInteractive", "-Command", launch)
	} else {
		cmd = hiddenCmd(runCtx, "powershell", "-NoProfile", "-NonInteractive", "-Command", psBody)
	}

	if err := cmd.Run(); err != nil {
		return &UpgradeResult{Success: false, Message: "No se pudo cambiar el estado de inicio."}, nil
	}

	stateLabel := "desactivado"
	if enabled {
		stateLabel = "activado"
	}
	return &UpgradeResult{
		Success: true,
		Message: fmt.Sprintf("%s %s en el inicio de Windows.", name, stateLabel),
	}, nil
}
