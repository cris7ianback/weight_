//go:build windows

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"
)

// ProcessInfo represents a running Windows process and its resource usage.
type ProcessInfo struct {
	PID         int     `json:"pid"`
	Name        string  `json:"name"`
	MemoryBytes int64   `json:"memoryBytes"`
	CPUSeconds  float64 `json:"cpuSeconds"`
	Path        string  `json:"path"`
}

// ProcessListResult holds the live snapshot of top running processes and system memory.
type ProcessListResult struct {
	TotalProcesses int           `json:"totalProcesses"`
	UsedRAMBytes   int64         `json:"usedRamBytes"`
	TotalRAMBytes  int64         `json:"totalRamBytes"`
	CPUPercent     int           `json:"cpuPercent"`
	Items          []ProcessInfo `json:"items"`
}

// GetLiveProcesses returns the top 45 running processes sorted by RAM usage, plus live CPU/RAM stats.
func GetLiveProcesses(ctx context.Context) (*ProcessListResult, error) {
	runCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()

	psScript := `
$ErrorActionPreference = 'SilentlyContinue'
$os = Get-CimInstance Win32_OperatingSystem | Select-Object -First 1 TotalVisibleMemorySize, FreePhysicalMemory
$cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
$procs = Get-Process | Where-Object { $_.Id -gt 4 } | Sort-Object WorkingSet64 -Descending
$total = $procs.Count
$top = $procs | Select-Object -First 45 | ForEach-Object {
    $p = ""
    try { $p = $_.Path } catch {}
    [PSCustomObject]@{
        pid         = [int]$_.Id
        name        = $_.ProcessName
        memoryBytes = [int64]$_.WorkingSet64
        cpuSeconds  = if ($_.CPU) { [math]::Round([double]$_.CPU, 1) } else { 0 }
        path        = $p
    }
}
[PSCustomObject]@{
    totalProcesses = [int]$total
    totalRamKB     = [int64]$os.TotalVisibleMemorySize
    freeRamKB      = [int64]$os.FreePhysicalMemory
    cpuPercent     = [int]([math]::Round([double]$cpu))
    items          = $top
} | ConvertTo-Json -Depth 3 -Compress
`
	cmd := hiddenCmd(runCtx, "powershell", "-NoProfile", "-NonInteractive", "-Command", psScript)
	var out bytes.Buffer
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("error leyendo procesos: %w", err)
	}

	var raw struct {
		TotalProcesses int             `json:"totalProcesses"`
		TotalRAMKB     int64           `json:"totalRamKB"`
		FreeRAMKB      int64           `json:"freeRamKB"`
		CPUPercent     int             `json:"cpuPercent"`
		Items          json.RawMessage `json:"items"`
	}
	if err := json.Unmarshal(bytes.TrimSpace(out.Bytes()), &raw); err != nil {
		return nil, err
	}

	items := decodeOneOrMany[ProcessInfo](raw.Items)
	sort.Slice(items, func(i, j int) bool {
		return items[i].MemoryBytes > items[j].MemoryBytes
	})

	totalRAM := raw.TotalRAMKB * 1024
	freeRAM := raw.FreeRAMKB * 1024
	usedRAM := int64(0)
	if totalRAM > freeRAM {
		usedRAM = totalRAM - freeRAM
	}

	return &ProcessListResult{
		TotalProcesses: raw.TotalProcesses,
		UsedRAMBytes:   usedRAM,
		TotalRAMBytes:  totalRAM,
		CPUPercent:     raw.CPUPercent,
		Items:          items,
	}, nil
}

// KillProcessByPID terminates a process by PID safely.
func KillProcessByPID(ctx context.Context, pid int) (*UpgradeResult, error) {
	if pid <= 4 {
		return &UpgradeResult{Success: false, Message: "No se puede cerrar un proceso crítico del sistema."}, nil
	}
	cmd := hiddenCmd(ctx, "taskkill", "/PID", strconv.Itoa(pid), "/F")
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &out
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(out.String())
		if msg == "" {
			msg = err.Error()
		}
		return &UpgradeResult{Success: false, Message: "No se pudo cerrar el proceso: " + msg}, nil
	}
	return &UpgradeResult{Success: true, Message: fmt.Sprintf("Proceso (PID %d) finalizado.", pid)}, nil
}
