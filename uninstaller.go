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
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"golang.org/x/sys/windows/registry"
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
	DisplayIcon          string `json:"displayIcon"`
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

func formatInstallDate(raw string) string {
	s := strings.TrimSpace(raw)
	if len(s) == 8 {
		if t, err := time.Parse("20060102", s); err == nil {
			return t.Format("2006-01-02")
		}
	}
	return s
}

func readRegString(k registry.Key, name string) string {
	v, _, err := k.GetStringValue(name)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(v)
}

func readRegUint(k registry.Key, name string) uint64 {
	v, _, err := k.GetIntegerValue(name)
	if err != nil {
		return 0
	}
	return v
}

// ListInstalledApps enumerates all user-visible installed programs directly from the Windows Registry in <15ms.
func ListInstalledApps(_ context.Context) (*InstalledAppsResult, error) {
	start := time.Now()

	type hiveSpec struct {
		root   registry.Key
		path   string
		isUser bool
	}

	hives := []hiveSpec{
		{registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall`, false},
		{registry.LOCAL_MACHINE, `SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall`, false},
		{registry.CURRENT_USER, `SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall`, true},
	}

	seen := make(map[string]bool)
	var items []InstalledApp
	var totalSize int64
	counter := 0

	for _, h := range hives {
		parent, err := registry.OpenKey(h.root, h.path, registry.ENUMERATE_SUB_KEYS)
		if err != nil {
			continue
		}
		subNames, err := parent.ReadSubKeyNames(-1)
		parent.Close()
		if err != nil {
			continue
		}

		for _, sub := range subNames {
			k, err := registry.OpenKey(h.root, h.path+`\`+sub, registry.QUERY_VALUE)
			if err != nil {
				continue
			}

			name := readRegString(k, "DisplayName")
			uninst := readRegString(k, "UninstallString")
			sysComp := readRegUint(k, "SystemComponent")
			parentKey := readRegString(k, "ParentKeyName")

			if name == "" || uninst == "" || sysComp == 1 || parentKey != "" {
				k.Close()
				continue
			}

			ver := readRegString(k, "DisplayVersion")
			key := strings.ToLower(name + "|" + ver)
			if seen[key] {
				k.Close()
				continue
			}
			seen[key] = true

			pub := readRegString(k, "Publisher")
			estKB := int64(readRegUint(k, "EstimatedSize"))
			instDate := formatInstallDate(readRegString(k, "InstallDate"))
			instLoc := readRegString(k, "InstallLocation")
			quietUninst := readRegString(k, "QuietUninstallString")
			dispIcon := readRegString(k, "DisplayIcon")
			k.Close()

			szBytes := estKB * 1024
			if szBytes < 0 {
				szBytes = 0
			}
			totalSize += szBytes

			items = append(items, InstalledApp{
				ID:                   fmt.Sprintf("app-%d", counter),
				Name:                 name,
				Publisher:            pub,
				Version:              ver,
				SizeBytes:            szBytes,
				InstallDate:          instDate,
				InstallLocation:      instLoc,
				UninstallString:      uninst,
				QuietUninstallString: quietUninst,
				DisplayIcon:          dispIcon,
				IsUserScoped:         h.isUser,
			})
			counter++
		}
	}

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

// IconRequest pairs an item ID with candidate icon/exe strings for batch icon extraction.
type IconRequest struct {
	ID      string `json:"id"`
	Icon    string `json:"icon"`
	Command string `json:"command"`
}

// ExtractIconsBatch extracts base64 PNG icons for a batch of apps/startup items asynchronously.
func ExtractIconsBatch(ctx context.Context, reqs []IconRequest) (map[string]string, error) {
	if len(reqs) == 0 {
		return map[string]string{}, nil
	}

	runCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()

	// Write request JSON to a temp file so we avoid command-line length limits
	tmpIn := filepath.Join(os.TempDir(), "weight_icon_reqs.json")
	data, err := json.Marshal(reqs)
	if err != nil {
		return nil, err
	}
	if err := os.WriteFile(tmpIn, data, 0o600); err != nil {
		return nil, err
	}
	defer os.Remove(tmpIn)

	psScript := fmt.Sprintf(`
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Drawing
$reqs = Get-Content -LiteralPath '%s' -Raw | ConvertFrom-Json
$cache = @{}
$res = @{}
foreach ($r in $reqs) {
    $cands = @()
    if ($r.icon) {
        $p = ($r.icon -split ',')[0].Trim().Trim('"')
        if ($p) { $cands += $p }
    }
    if ($r.command -and ($r.command -notmatch '(?i)msiexec')) {
        if ($r.command -match '^"([^"]+\.exe)"') { $cands += $matches[1] }
        elseif ($r.command -match '^([^\s]+\.exe)') { $cands += $matches[1] }
    }
    foreach ($c in $cands) {
        $exp = [Environment]::ExpandEnvironmentVariables($c)
        if (-not $exp -or -not (Test-Path -LiteralPath $exp -PathType Leaf)) { continue }
        $k = $exp.ToLowerInvariant()
        if ($cache.ContainsKey($k)) {
            if ($cache[$k]) { $res[$r.id] = $cache[$k]; break }
            continue
        }
        $uri = ""
        try {
            $ic = [System.Drawing.Icon]::ExtractAssociatedIcon($exp)
            if ($ic) {
                $bmp = $ic.ToBitmap()
                $ms = New-Object System.IO.MemoryStream
                $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
                $uri = "data:image/png;base64," + [Convert]::ToBase64String($ms.ToArray())
                $ms.Dispose(); $bmp.Dispose(); $ic.Dispose()
            }
        } catch {}
        $cache[$k] = $uri
        if ($uri) { $res[$r.id] = $uri; break }
    }
}
$res | ConvertTo-Json -Compress
`, strings.ReplaceAll(tmpIn, "'", "''"))

	cmd := hiddenCmd(runCtx, "powershell", "-NoProfile", "-NonInteractive", "-Command", psScript)
	var out bytes.Buffer
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		return map[string]string{}, nil
	}

	raw := bytes.TrimSpace(out.Bytes())
	if len(raw) == 0 || string(raw) == "null" {
		return map[string]string{}, nil
	}

	result := make(map[string]string)
	_ = json.Unmarshal(raw, &result)
	return result, nil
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
func RunAppUninstaller(ctx context.Context, appName, quietUninstallString, uninstallString string, isUserScoped bool) (*UpgradeResult, error) {
	silentCmd := buildSilentUninstallCommand(quietUninstallString, uninstallString)
	if silentCmd == "" {
		return nil, errors.New("comando de desinstalación vacío")
	}

	runCtx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()

	if isUserScoped {
		cmd := hiddenCmd(runCtx, "cmd", "/c", silentCmd)
		if err := cmd.Run(); err == nil {
			return &UpgradeResult{
				Success: true,
				Message: fmt.Sprintf("%s se desinstaló automáticamente.", appName),
			}, nil
		}
	}

	escapedCmd := strings.ReplaceAll(silentCmd, "'", "''")
	psScript := fmt.Sprintf(`
$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','%s' -Verb RunAs -WindowStyle Hidden -PassThru -Wait
exit $p.ExitCode
`, escapedCmd)

	cmd := hiddenCmd(runCtx, "powershell", "-NoProfile", "-NonInteractive", "-Command", psScript)
	if err := cmd.Run(); err != nil {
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

// FindAppLeftovers scans AppData, ProgramData, and the app's install location for orphaned folders after uninstall.
func FindAppLeftovers(ctx context.Context, appName, installLocation string) []JunkItem {
	cleanName := strings.TrimSpace(appName)
	lowerName := strings.ToLower(cleanName)
	baseToken := regexp.MustCompile(`[\(\[].*?[\)\]]`).ReplaceAllString(lowerName, "")
	baseToken = regexp.MustCompile(`\s+v?\d+(\.\d+)*.*$`).ReplaceAllString(strings.TrimSpace(baseToken), "")
	baseToken = strings.TrimSpace(baseToken)

	blocked := map[string]bool{
		"microsoft": true, "windows": true, "system": true, "common": true,
		"google": true, "adobe": true, "intel": true, "nvidia": true, "amd": true,
		"app": true, "update": true, "setup": true, "driver": true, "runtime": true,
	}

	var items []JunkItem
	seen := make(map[string]bool)

	addIfDir := func(p, reason string) {
		if p == "" {
			return
		}
		norm := normalizePath(p)
		if seen[norm] {
			return
		}
		info, err := os.Lstat(p)
		if err != nil || !info.IsDir() || isReparsePoint(info) {
			return
		}
		sz, cnt := measureDirStats(ctx, p)
		if sz == 0 && cnt == 0 {
			return
		}
		seen[norm] = true
		items = append(items, JunkItem{
			ID:         norm,
			Name:       filepath.Base(p),
			Path:       p,
			Size:       sz,
			FileCount:  cnt,
			IsDir:      true,
			SafeDelete: false,
			Reason:     reason,
		})
	}

	if loc := strings.TrimSpace(installLocation); loc != "" {
		cleanLoc := filepath.Clean(loc)
		lowerLoc := strings.ToLower(cleanLoc)
		if len(cleanLoc) > 10 &&
			!strings.HasSuffix(lowerLoc, `\program files`) &&
			!strings.HasSuffix(lowerLoc, `\program files (x86)`) &&
			!strings.HasSuffix(lowerLoc, `\appdata\local`) &&
			!strings.HasSuffix(lowerLoc, `\appdata\roaming`) {
			addIfDir(cleanLoc, "Carpeta de instalación residual")
		}
	}

	if len(baseToken) >= 4 && !blocked[baseToken] {
		roots := []struct {
			dir   string
			label string
		}{
			{os.Getenv("LOCALAPPDATA"), "Residuo en AppData\\Local"},
			{os.Getenv("APPDATA"), "Residuo en AppData\\Roaming"},
			{os.Getenv("ProgramData"), "Residuo en ProgramData"},
		}
		compactToken := strings.ReplaceAll(baseToken, " ", "")

		for _, r := range roots {
			if r.dir == "" {
				continue
			}
			entries, err := os.ReadDir(r.dir)
			if err != nil {
				continue
			}
			for _, e := range entries {
				if !e.IsDir() {
					continue
				}
				eLower := strings.ToLower(e.Name())
				eCompact := strings.ReplaceAll(eLower, " ", "")
				if eLower == baseToken || eCompact == compactToken {
					addIfDir(filepath.Join(r.dir, e.Name()), r.label)
				}
			}
		}
	}

	sort.Slice(items, func(i, j int) bool {
		return items[i].Size > items[j].Size
	})
	return items
}
