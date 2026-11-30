//go:build windows

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os/exec"
	"regexp"
	"sort"
	"strings"
	"time"
)

// InstalledApp represents a Windows application registered in Uninstall registry hives.
type InstalledApp struct {
	ID                   string `json:"id"`
	Name                 string `json:"name"`
	Publisher            string `json:"publisher"`
	Version              string `json:"version"`
	SizeBytes            int64  `json:"sizeBytes"`
	InstallDate          string `json:"installDate"`
	InstallLocation      string `json:"installLocation"`
	UninstallString      string `json:"uninstallString"`
	QuietUninstallString string `json:"quietUninstallString"`
	IsUserScoped         bool   `json:"isUserScoped"`
	Icon                 string `json:"icon"`
}

// InstalledAppsResult holds all detected uninstallable programs.
type InstalledAppsResult struct {
	TotalCount     int            `json:"totalCount"`
	TotalSizeBytes int64          `json:"totalSizeBytes"`
	ElapsedMs      int64          `json:"elapsedMs"`
	Items          []InstalledApp `json:"items"`
}

type rawInstalledApp struct {
	DisplayName          string `json:"DisplayName"`
	Publisher            string `json:"Publisher"`
	DisplayVersion       string `json:"DisplayVersion"`
	EstimatedSizeKB      int64  `json:"EstimatedSize"`
	InstallDate          string `json:"InstallDate"`
	InstallLocation      string `json:"InstallLocation"`
	UninstallString      string `json:"UninstallString"`
	QuietUninstallString string `json:"QuietUninstallString"`
	PSPath               string `json:"PSPath"`
	IconData             string `json:"IconData"`
}

func formatInstallDate(raw string) string {
	s := strings.TrimSpace(raw)
	if len(s) == 8 {
		if t, err := time.Parse("20060102", s); err == nil {
			return t.Format("2006-01-02")
		}
	}
	return s
}

// ListInstalledApps enumerates all user-visible installed programs from the Windows Registry.
func ListInstalledApps(ctx context.Context) (*InstalledAppsResult, error) {
	start := time.Now()

	runCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()

	psScript := `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Drawing
$iconCache = @{}

function Get-IconDataUri([string]$displayIcon, [string]$uninstStr) {
    $candidates = @()
    if ($displayIcon) {
        $p = ($displayIcon -split ',')[0].Trim().Trim('"')
        if ($p) { $candidates += $p }
    }
    if ($uninstStr -and ($uninstStr -notmatch '(?i)msiexec')) {
        if ($uninstStr -match '^"([^"]+\.exe)"') {
            $candidates += $matches[1]
        } elseif ($uninstStr -match '^([^\s]+\.exe)') {
            $candidates += $matches[1]
        }
    }

    foreach ($cand in $candidates) {
        $expanded = [Environment]::ExpandEnvironmentVariables($cand)
        if (-not $expanded -or -not (Test-Path -LiteralPath $expanded -PathType Leaf)) { continue }
        $key = $expanded.ToLowerInvariant()
        if ($iconCache.ContainsKey($key)) { return $iconCache[$key] }

        $dataUri = ""
        try {
            $icon = [System.Drawing.Icon]::ExtractAssociatedIcon($expanded)
            if ($icon) {
                $bmp = $icon.ToBitmap()
                $ms = New-Object System.IO.MemoryStream
                $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
                $dataUri = "data:image/png;base64," + [Convert]::ToBase64String($ms.ToArray())
                $ms.Dispose()
                $bmp.Dispose()
                $icon.Dispose()
            }
        } catch {}
        $iconCache[$key] = $dataUri
        if ($dataUri) { return $dataUri }
    }
    return ""
}

$paths = @(
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
$apps = Get-ItemProperty $paths | Where-Object {
    $_.DisplayName -and $_.UninstallString -and ($_.SystemComponent -ne 1) -and (-not $_.ParentKeyName)
} | ForEach-Object {
    [PSCustomObject]@{
        DisplayName          = $_.DisplayName
        Publisher            = $_.Publisher
        DisplayVersion       = $_.DisplayVersion
        EstimatedSize        = [int64]$_.EstimatedSize
        InstallDate          = $_.InstallDate
        InstallLocation      = $_.InstallLocation
        UninstallString      = $_.UninstallString
        QuietUninstallString = $_.QuietUninstallString
        PSPath               = $_.PSPath
        IconData             = Get-IconDataUri $_.DisplayIcon $_.UninstallString
    }
}
$apps | ConvertTo-Json -Compress
`
	cmd := hiddenCmd(runCtx, "powershell", "-NoProfile", "-NonInteractive", "-Command", psScript)
	var out bytes.Buffer
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("error listando programas instalados: %w", err)
	}

	raw := bytes.TrimSpace(out.Bytes())
	if len(raw) == 0 || string(raw) == "null" {
		return &InstalledAppsResult{
			ElapsedMs: time.Since(start).Milliseconds(),
			Items:     []InstalledApp{},
		}, nil
	}

	var rows []rawInstalledApp
	if raw[0] == '[' {
		if err := json.Unmarshal(raw, &rows); err != nil {
			return nil, err
		}
	} else {
		var single rawInstalledApp
		if err := json.Unmarshal(raw, &single); err == nil {
			rows = append(rows, single)
		}
	}

	seen := make(map[string]bool)
	var items []InstalledApp
	var totalSize int64

	for idx, r := range rows {
		name := strings.TrimSpace(r.DisplayName)
		uninst := strings.TrimSpace(r.UninstallString)
		if name == "" || uninst == "" {
			continue
		}
		key := strings.ToLower(name + "|" + strings.TrimSpace(r.DisplayVersion))
		if seen[key] {
			continue
		}
		seen[key] = true

		szBytes := r.EstimatedSizeKB * 1024
		if szBytes < 0 {
			szBytes = 0
		}
		totalSize += szBytes

		items = append(items, InstalledApp{
			ID:                   fmt.Sprintf("app-%d", idx),
			Name:                 name,
			Publisher:            strings.TrimSpace(r.Publisher),
			Version:              strings.TrimSpace(r.DisplayVersion),
			SizeBytes:            szBytes,
			InstallDate:          formatInstallDate(r.InstallDate),
			InstallLocation:      strings.TrimSpace(r.InstallLocation),
			UninstallString:      uninst,
			QuietUninstallString: strings.TrimSpace(r.QuietUninstallString),
			IsUserScoped:         strings.Contains(strings.ToUpper(r.PSPath), "HKEY_CURRENT_USER"),
			Icon:                 r.IconData,
		})
	}

	// Default sort: largest estimated size first, then alphabetically
	sort.Slice(items, func(i, j int) bool {
		if items[i].SizeBytes != items[j].SizeBytes {
			return items[i].SizeBytes > items[j].SizeBytes
		}
		return strings.ToLower(items[i].Name) < strings.ToLower(items[j].Name)
	})

	return &InstalledAppsResult{
		TotalCount:     len(items),
		TotalSizeBytes: totalSize,
		ElapsedMs:      time.Since(start).Milliseconds(),
		Items:          items,
	}, nil
}

var (
	msiInstallFlagRe = regexp.MustCompile(`(?i)(\s)/I(\s|\{)`)
	innoUninstRe     = regexp.MustCompile(`(?i)unins\d+\.exe`)
)

// normalizeUninstallCommand converts MsiExec /I{GUID} into /X{GUID} so it actually uninstalls.
func normalizeUninstallCommand(raw string) string {
	cmd := strings.TrimSpace(raw)
	if strings.Contains(strings.ToLower(cmd), "msiexec") {
		cmd = msiInstallFlagRe.ReplaceAllString(cmd, "${1}/X${2}")
	}
	return cmd
}

// buildSilentUninstallCommand produces an automatic/silent uninstall command for MSI, Inno, NSIS, Squirrel, or QuietUninstallString.
func buildSilentUninstallCommand(quietCmd, normalCmd string) string {
	if q := strings.TrimSpace(quietCmd); q != "" {
		return normalizeUninstallCommand(q)
	}

	norm := normalizeUninstallCommand(normalCmd)
	if norm == "" {
		return ""
	}
	lower := strings.ToLower(norm)

	// 1. Windows Installer (MSI)
	if strings.Contains(lower, "msiexec") {
		if !strings.Contains(lower, "/q") {
			norm += " /qn /norestart"
		}
		return norm
	}

	// 2. Inno Setup (unins000.exe, etc.)
	if innoUninstRe.MatchString(norm) {
		if !strings.Contains(lower, "/verysilent") && !strings.Contains(lower, "/silent") {
			norm += " /VERYSILENT /SUPPRESSMSGBOXES /NORESTART"
		}
		return norm
	}

	// 3. Squirrel / Electron (Update.exe --uninstall)
	if strings.Contains(lower, "update.exe") && strings.Contains(lower, "--uninstall") {
		if !strings.Contains(lower, " -s") {
			norm += " -s"
		}
		return norm
	}

	// 4. NSIS / generic .exe uninstaller
	if !strings.Contains(lower, " /s") && !strings.Contains(lower, " --silent") && !strings.Contains(lower, " /quiet") {
		norm += " /S"
	}
	return norm
}

// RunAppUninstaller automatically uninstalls a program silently and waits for completion.
// Uses elevation (UAC) for system-wide HKLM apps, and runs directly for user-scoped HKCU apps.
func RunAppUninstaller(ctx context.Context, appName, quietUninstallString, uninstallString string, isUserScoped bool) (*UpgradeResult, error) {
	silentCmd := buildSilentUninstallCommand(quietUninstallString, uninstallString)
	if silentCmd == "" {
		return nil, errors.New("comando de desinstalación vacío")
	}

	runCtx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()

	// For per-user (HKCU) apps, run directly without UAC prompt and wait for exit
	if isUserScoped {
		cmd := hiddenCmd(runCtx, "cmd", "/c", silentCmd)
		if err := cmd.Run(); err == nil {
			return &UpgradeResult{
				Success: true,
				Message: fmt.Sprintf("%s se desinstaló automáticamente.", appName),
			}, nil
		}
	}

	// For system-wide (HKLM) apps or if direct run needed elevation, run elevated & wait
	escapedCmd := strings.ReplaceAll(silentCmd, "'", "''")
	psScript := fmt.Sprintf(`
$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','%s' -Verb RunAs -WindowStyle Hidden -PassThru -Wait
exit $p.ExitCode
`, escapedCmd)

	cmd := hiddenCmd(runCtx, "powershell", "-NoProfile", "-NonInteractive", "-Command", psScript)
	if err := cmd.Run(); err != nil {
		// Fallback: launch standard interactive uninstaller so user is never blocked
		fallback := normalizeUninstallCommand(uninstallString)
		_ = exec.Command("cmd", "/c", fallback).Start()
		return &UpgradeResult{
			Success: false,
			Message: fmt.Sprintf("No se pudo desinstalar en silencio; se abrió el desinstalador manual de %s.", appName),
		}, nil
	}

	return &UpgradeResult{
		Success: true,
		Message: fmt.Sprintf("%s se desinstaló automáticamente.", appName),
	}, nil
}
