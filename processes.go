//go:build windows

package main

import (
	"bytes"
	"context"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"sync"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	kernel32DLL              = windows.NewLazySystemDLL("kernel32.dll")
	psapiDLL                 = windows.NewLazySystemDLL("psapi.dll")
	procGlobalMemoryStatusEx = kernel32DLL.NewProc("GlobalMemoryStatusEx")
	procGetSystemTimes       = kernel32DLL.NewProc("GetSystemTimes")
	procGetProcessMemoryInfo = psapiDLL.NewProc("GetProcessMemoryInfo")
)

type memoryStatusEx struct {
	dwLength                uint32
	dwMemoryLoad            uint32
	ullTotalPhys            uint64
	ullAvailPhys            uint64
	ullTotalPageFile        uint64
	ullAvailPageFile        uint64
	ullTotalVirtual         uint64
	ullAvailVirtual         uint64
	ullAvailExtendedVirtual uint64
}

type processMemoryCounters struct {
	cb                         uint32
	pageFaultCount             uint32
	peakWorkingSetSize         uintptr
	workingSetSize             uintptr
	quotaPeakPagedPoolUsage    uintptr
	quotaPagedPoolUsage        uintptr
	quotaPeakNonPagedPoolUsage uintptr
	quotaNonPagedPoolUsage     uintptr
	pagefileUsage              uintptr
	peakPagefileUsage          uintptr
}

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

var (
	cpuSampleMu   sync.Mutex
	prevIdleTime  uint64
	prevTotalTime uint64
	hasPrevCPU    bool
)

func fileTimeToUint64(ft windows.Filetime) uint64 {
	return (uint64(ft.HighDateTime) << 32) | uint64(ft.LowDateTime)
}

func sampleSystemCPUPercent() int {
	var idle, kernel, user windows.Filetime
	r1, _, _ := procGetSystemTimes.Call(
		uintptr(unsafe.Pointer(&idle)),
		uintptr(unsafe.Pointer(&kernel)),
		uintptr(unsafe.Pointer(&user)),
	)
	if r1 == 0 {
		return 0
	}

	idleVal := fileTimeToUint64(idle)
	totalVal := fileTimeToUint64(kernel) + fileTimeToUint64(user)

	cpuSampleMu.Lock()
	defer cpuSampleMu.Unlock()

	if !hasPrevCPU {
		prevIdleTime = idleVal
		prevTotalTime = totalVal
		hasPrevCPU = true
		return 0
	}

	deltaIdle := idleVal - prevIdleTime
	deltaTotal := totalVal - prevTotalTime
	prevIdleTime = idleVal
	prevTotalTime = totalVal

	if deltaTotal == 0 {
		return 0
	}
	usage := (float64(deltaTotal-deltaIdle) / float64(deltaTotal)) * 100.0
	if usage < 0 {
		usage = 0
	}
	if usage > 100 {
		usage = 100
	}
	return int(math.Round(usage))
}

func querySystemMemory() (usedBytes, totalBytes int64) {
	var ms memoryStatusEx
	ms.dwLength = uint32(unsafe.Sizeof(ms))
	r1, _, _ := procGlobalMemoryStatusEx.Call(uintptr(unsafe.Pointer(&ms)))
	if r1 == 0 {
		return 0, 0
	}
	totalBytes = int64(ms.ullTotalPhys)
	if ms.ullTotalPhys >= ms.ullAvailPhys {
		usedBytes = int64(ms.ullTotalPhys - ms.ullAvailPhys)
	}
	return usedBytes, totalBytes
}

// GetLiveProcesses enumerates running processes via native Win32 APIs in <15ms (zero PowerShell).
func GetLiveProcesses(_ context.Context) (*ProcessListResult, error) {
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil, fmt.Errorf("error leyendo procesos: %w", err)
	}
	defer windows.CloseHandle(snap)

	var pe windows.ProcessEntry32
	pe.Size = uint32(unsafe.Sizeof(pe))
	if err := windows.Process32First(snap, &pe); err != nil {
		return nil, err
	}

	var all []ProcessInfo
	totalCount := 0
	pathBuf := make([]uint16, 512)

	for {
		pid := int(pe.ProcessID)
		if pid > 4 {
			totalCount++
			name := strings.TrimSuffix(windows.UTF16ToString(pe.ExeFile[:]), ".exe")
			var memBytes int64
			var cpuSecs float64
			var exePath string

			h, openErr := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION|windows.PROCESS_VM_READ, false, pe.ProcessID)
			if openErr != nil {
				h, openErr = windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pe.ProcessID)
			}
			if openErr == nil {
				var pmc processMemoryCounters
				pmc.cb = uint32(unsafe.Sizeof(pmc))
				if r1, _, _ := procGetProcessMemoryInfo.Call(uintptr(h), uintptr(unsafe.Pointer(&pmc)), uintptr(pmc.cb)); r1 != 0 {
					memBytes = int64(pmc.workingSetSize)
				}

				var cTime, eTime, kTime, uTime windows.Filetime
				if err := windows.GetProcessTimes(h, &cTime, &eTime, &kTime, &uTime); err == nil {
					totalTicks := fileTimeToUint64(kTime) + fileTimeToUint64(uTime)
					cpuSecs = math.Round((float64(totalTicks)/1e7)*10) / 10
				}

				sz := uint32(len(pathBuf))
				if err := windows.QueryFullProcessImageName(h, 0, &pathBuf[0], &sz); err == nil && sz > 0 {
					exePath = windows.UTF16ToString(pathBuf[:sz])
				}

				_ = windows.CloseHandle(h)
			}

			all = append(all, ProcessInfo{
				PID:         pid,
				Name:        name,
				MemoryBytes: memBytes,
				CPUSeconds:  cpuSecs,
				Path:        exePath,
			})
		}

		if err := windows.Process32Next(snap, &pe); err != nil {
			break
		}
	}

	sort.Slice(all, func(i, j int) bool {
		if all[i].MemoryBytes != all[j].MemoryBytes {
			return all[i].MemoryBytes > all[j].MemoryBytes
		}
		return strings.ToLower(all[i].Name) < strings.ToLower(all[j].Name)
	})

	if len(all) > 45 {
		all = all[:45]
	}

	usedRAM, totalRAM := querySystemMemory()
	cpuPct := sampleSystemCPUPercent()

	return &ProcessListResult{
		TotalProcesses: totalCount,
		UsedRAMBytes:   usedRAM,
		TotalRAMBytes:  totalRAM,
		CPUPercent:     cpuPct,
		Items:          all,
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
