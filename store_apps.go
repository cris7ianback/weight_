//go:build windows

package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"
)

// StoreApp represents a removable Microsoft Store (AppX / UWP) application.
type StoreApp struct {
	Name            string `json:"name"`
	PackageFullName string `json:"packageFullName"`
	Publisher       string `json:"publisher"`
	Version         string `json:"version"`
}

// StoreAppsResult holds all removable Microsoft Store apps.
type StoreAppsResult struct {
	TotalCount int        `json:"totalCount"`
	ElapsedMs  int64      `json:"elapsedMs"`
	Items      []StoreApp `json:"items"`
}

// ListStoreApps enumerates user-removable Microsoft Store (AppX) applications.
func ListStoreApps(ctx context.Context) (*StoreAppsResult, error) {
	start := time.Now()

	runCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()

	psScript := `
$ErrorActionPreference = 'SilentlyContinue'
$pkgs = Get-AppxPackage | Where-Object {
    (-not $_.IsFramework) -and (-not $_.NonRemovable) -and ($_.SignatureKind -ne 'System') -and $_.PackageFullName
} | ForEach-Object {
    $disp = $_.Name
    if ($disp -match '\.') {
        $parts = $disp -split '\.'
        if ($parts.Length -ge 2) { $disp = $parts[-1] }
    }
    $pub = $_.Publisher
    if ($pub -match 'CN=([^,]+)') { $pub = $matches[1] }
    [PSCustomObject]@{
        name            = $disp
        packageFullName = $_.PackageFullName
        publisher       = $pub
        version         = [string]$_.Version
    }
}
$pkgs | ConvertTo-Json -Compress
`
	cmd := hiddenCmd(runCtx, "powershell", "-NoProfile", "-NonInteractive", "-Command", psScript)
	var out bytes.Buffer
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("error listando apps de Microsoft Store: %w", err)
	}

	raw := bytes.TrimSpace(out.Bytes())
	if len(raw) == 0 || string(raw) == "null" {
		return &StoreAppsResult{
			ElapsedMs: time.Since(start).Milliseconds(),
			Items:     []StoreApp{},
		}, nil
	}

	items := decodeOneOrMany[StoreApp](raw)
	sort.Slice(items, func(i, j int) bool {
		return strings.ToLower(items[i].Name) < strings.ToLower(items[j].Name)
	})

	return &StoreAppsResult{
		TotalCount: len(items),
		ElapsedMs:  time.Since(start).Milliseconds(),
		Items:      items,
	}, nil
}

// RemoveStoreApp uninstalls a Microsoft Store AppX package silently.
func RemoveStoreApp(ctx context.Context, packageFullName, displayName string) (*UpgradeResult, error) {
	pkg := strings.TrimSpace(packageFullName)
	if pkg == "" {
		return nil, errors.New("paquete AppX vacío")
	}

	runCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()

	safePkg := strings.ReplaceAll(pkg, "'", "''")
	cmd := hiddenCmd(runCtx, "powershell", "-NoProfile", "-NonInteractive", "-Command",
		fmt.Sprintf("Remove-AppxPackage -Package '%s' -ErrorAction Stop", safePkg),
	)
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &out
	if err := cmd.Run(); err != nil {
		return &UpgradeResult{
			Success: false,
			Message: fmt.Sprintf("No se pudo desinstalar %s (puede estar protegida por Windows).", displayName),
		}, nil
	}
	return &UpgradeResult{
		Success: true,
		Message: fmt.Sprintf("%s fue desinstalada de Microsoft Store.", displayName),
	}, nil
}

