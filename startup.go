//go:build windows

package main

import (
	"context"
	"fmt"
	"os/exec"
	"sort"
	"strings"
	"time"

	"golang.org/x/sys/windows/registry"
)

// StartupItem represents an application configured to run at Windows login.
type StartupItem struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Command string `json:"command"`
	Scope   string `json:"scope"` // "HKCU" | "HKLM"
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

// ListStartupItems reads HKCU and HKLM Run keys natively in Go Registry (<5ms).
func ListStartupItems(_ context.Context) (*StartupListResult, error) {
	start := time.Now()

	type scopeSpec struct {
		name         string
		root         registry.Key
		runPath      string
		approvedPath string
	}

	scopes := []scopeSpec{
		{
			name:         "HKCU",
			root:         registry.CURRENT_USER,
			runPath:      `Software\Microsoft\Windows\CurrentVersion\Run`,
			approvedPath: `Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run`,
		},
		{
			name:         "HKLM",
			root:         registry.LOCAL_MACHINE,
			runPath:      `SOFTWARE\Microsoft\Windows\CurrentVersion\Run`,
			approvedPath: `SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run`,
		},
	}

	var items []StartupItem
	enabledCount := 0

	for _, sc := range scopes {
		runKey, err := registry.OpenKey(sc.root, sc.runPath, registry.QUERY_VALUE)
		if err != nil {
			continue
		}
		valNames, err := runKey.ReadValueNames(-1)
		if err != nil {
			runKey.Close()
			continue
		}

		approvedKey, appErr := registry.OpenKey(sc.root, sc.approvedPath, registry.QUERY_VALUE)

		for _, vn := range valNames {
			cmdVal, _, err := runKey.GetStringValue(vn)
			if err != nil || strings.TrimSpace(cmdVal) == "" {
				continue
			}

			enabled := true
			if appErr == nil {
				if bin, _, err := approvedKey.GetBinaryValue(vn); err == nil && len(bin) >= 1 {
					if (bin[0] & 1) == 1 {
						enabled = false
					}
				}
			}

			if enabled {
				enabledCount++
			}

			items = append(items, StartupItem{
				ID:      sc.name + "|" + vn,
				Name:    vn,
				Command: strings.TrimSpace(cmdVal),
				Scope:   sc.name,
				Enabled: enabled,
			})
		}

		if appErr == nil {
			approvedKey.Close()
		}
		runKey.Close()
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

	firstByte := byte(0x03) // Disabled
	if enabled {
		firstByte = byte(0x02) // Enabled
	}
	binVal := []byte{firstByte, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}

	// HKCU can be written directly in Go in <1ms without spawning PowerShell!
	if !strings.EqualFold(scope, "HKLM") {
		k, _, err := registry.CreateKey(
			registry.CURRENT_USER,
			`Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run`,
			registry.SET_VALUE,
		)
		if err != nil {
			return &UpgradeResult{Success: false, Message: "No se pudo actualizar el inicio: " + err.Error()}, nil
		}
		err = k.SetBinaryValue(name, binVal)
		k.Close()
		if err != nil {
			return &UpgradeResult{Success: false, Message: "No se pudo actualizar el inicio: " + err.Error()}, nil
		}
		stateLabel := "desactivado"
		if enabled {
			stateLabel = "activado"
		}
		return &UpgradeResult{Success: true, Message: fmt.Sprintf("%s %s en el inicio de Windows.", name, stateLabel)}, nil
	}

	// HKLM requires elevation
	regPath := `HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run`
	safeName := strings.ReplaceAll(name, "'", "''")
	psBody := fmt.Sprintf(`
if (-not (Test-Path '%s')) { New-Item -Path '%s' -Force | Out-Null }
[byte[]]$val = 0x%02x,0,0,0,0,0,0,0,0,0,0,0
Set-ItemProperty -Path '%s' -Name '%s' -Value $val -Type Binary
`, regPath, regPath, firstByte, regPath, safeName)

	runCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()

	scriptPath := fmt.Sprintf(`%s\weight_startup_toggle.ps1`, strings.TrimRight(getTempDir(), `\`))
	if err := writeUTF8File(scriptPath, psBody); err != nil {
		return &UpgradeResult{Success: false, Message: err.Error()}, nil
	}
	launch := fmt.Sprintf(`Start-Process powershell -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','%s'`, strings.ReplaceAll(scriptPath, "'", "''"))
	cmd := exec.CommandContext(runCtx, "powershell", "-NoProfile", "-NonInteractive", "-Command", launch)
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
