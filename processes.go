//go:build windows

package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"fmt"
	"math"
	"net"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	kernel32DLL              = windows.NewLazySystemDLL("kernel32.dll")
	psapiDLL                 = windows.NewLazySystemDLL("psapi.dll")
	iphlpapiDLL              = windows.NewLazySystemDLL("iphlpapi.dll")
	procGlobalMemoryStatusEx = kernel32DLL.NewProc("GlobalMemoryStatusEx")
	procGetSystemTimes       = kernel32DLL.NewProc("GetSystemTimes")
	procGetProcessMemoryInfo = psapiDLL.NewProc("GetProcessMemoryInfo")
	procGetExtendedTcpTable  = iphlpapiDLL.NewProc("GetExtendedTcpTable")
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

// ProcessInfo represents a running Windows process and its live resource usage.
type ProcessInfo struct {
	PID         int     `json:"pid"`
	Name        string  `json:"name"`
	MemoryBytes int64   `json:"memoryBytes"`
	CPUSeconds  float64 `json:"cpuSeconds"`
	CPUPercent  float64 `json:"cpuPercent"`
	Path        string  `json:"path"`
}

// ProcessGroup aggregates multi-process applications (e.g. Chrome, Edge, Discord, VS Code).
type ProcessGroup struct {
	Name          string        `json:"name"`
	InstanceCount int           `json:"instanceCount"`
	MemoryBytes   int64         `json:"memoryBytes"`
	CPUPercent    float64       `json:"cpuPercent"`
	CPUSeconds    float64       `json:"cpuSeconds"`
	Path          string        `json:"path"`
	LeadPID       int           `json:"leadPid"`
	Processes     []ProcessInfo `json:"processes"`
}

// ProcessListResult holds the live snapshot of individual processes, grouped apps, and system load.
type ProcessListResult struct {
	TotalProcesses int            `json:"totalProcesses"`
	UsedRAMBytes   int64          `json:"usedRamBytes"`
	TotalRAMBytes  int64          `json:"totalRamBytes"`
	CPUPercent     int            `json:"cpuPercent"`
	Items          []ProcessInfo  `json:"items"`
	Groups         []ProcessGroup `json:"groups"`
}

// ListeningPortInfo represents a local TCP port in LISTENING state mapped to its owning process.
type ListeningPortInfo struct {
	Port         int    `json:"port"`
	Protocol     string `json:"protocol"` // "TCP" | "TCP6"
	LocalAddress string `json:"localAddress"`
	PID          int    `json:"pid"`
	ProcessName  string `json:"processName"`
	ProcessPath  string `json:"processPath"`
}

// PortListResult holds all active listening local ports.
type PortListResult struct {
	TotalPorts int                 `json:"totalPorts"`
	ElapsedMs  int64               `json:"elapsedMs"`
	Items      []ListeningPortInfo `json:"items"`
}

var (
	cpuSampleMu   sync.Mutex
	prevIdleTime  uint64
	prevTotalTime uint64
	hasPrevCPU    bool

	procSampleMu   sync.Mutex
	prevProcTicks  map[int]uint64
	prevSampleWall time.Time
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

// GetLiveProcesses enumerates running processes via native Win32 APIs in <15ms (zero PowerShell),
// calculating real-time per-process CPU % and grouping multi-process apps.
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

	nowWall := time.Now()
	procSampleMu.Lock()
	oldTicks := prevProcTicks
	oldWall := prevSampleWall
	procSampleMu.Unlock()

	var wallDeltaTicks float64
	numCPU := float64(runtime.NumCPU())
	if numCPU < 1 {
		numCPU = 1
	}
	if !oldWall.IsZero() {
		elapsedSec := nowWall.Sub(oldWall).Seconds()
		if elapsedSec >= 0.15 {
			// Filetime ticks are 100-nanosecond intervals (1e7 per second)
			wallDeltaTicks = elapsedSec * 1e7 * numCPU
		}
	}

	newTicks := make(map[int]uint64, 256)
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
			var cpuPct float64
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
					newTicks[pid] = totalTicks
					cpuSecs = math.Round((float64(totalTicks)/1e7)*10) / 10
					if wallDeltaTicks > 0 && oldTicks != nil {
						if prev, exists := oldTicks[pid]; exists && totalTicks >= prev {
							pct := (float64(totalTicks-prev) / wallDeltaTicks) * 100.0
							if pct > 100 {
								pct = 100
							}
							cpuPct = math.Round(pct*10) / 10
						}
					}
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
				CPUPercent:  cpuPct,
				Path:        exePath,
			})
		}

		if err := windows.Process32Next(snap, &pe); err != nil {
			break
		}
	}

	procSampleMu.Lock()
	prevProcTicks = newTicks
	prevSampleWall = nowWall
	procSampleMu.Unlock()

	// Build grouped applications from ALL active processes before slicing individual top list
	groupMap := make(map[string]*ProcessGroup)
	for _, p := range all {
		key := strings.ToLower(p.Name)
		g, ok := groupMap[key]
		if !ok {
			g = &ProcessGroup{
				Name:    p.Name,
				Path:    p.Path,
				LeadPID: p.PID,
			}
			groupMap[key] = g
		}
		g.InstanceCount++
		g.MemoryBytes += p.MemoryBytes
		g.CPUPercent = math.Round((g.CPUPercent+p.CPUPercent)*10) / 10
		g.CPUSeconds = math.Round((g.CPUSeconds+p.CPUSeconds)*10) / 10
		if g.Path == "" && p.Path != "" {
			g.Path = p.Path
		}
		g.Processes = append(g.Processes, p)
	}

	groups := make([]ProcessGroup, 0, len(groupMap))
	for _, g := range groupMap {
		sort.Slice(g.Processes, func(i, j int) bool {
			return g.Processes[i].MemoryBytes > g.Processes[j].MemoryBytes
		})
		if len(g.Processes) > 0 {
			g.LeadPID = g.Processes[0].PID
		}
		groups = append(groups, *g)
	}

	sort.Slice(groups, func(i, j int) bool {
		if groups[i].MemoryBytes != groups[j].MemoryBytes {
			return groups[i].MemoryBytes > groups[j].MemoryBytes
		}
		return strings.ToLower(groups[i].Name) < strings.ToLower(groups[j].Name)
	})
	if len(groups) > 50 {
		groups = groups[:50]
	}

	sort.Slice(all, func(i, j int) bool {
		if all[i].MemoryBytes != all[j].MemoryBytes {
			return all[i].MemoryBytes > all[j].MemoryBytes
		}
		return strings.ToLower(all[i].Name) < strings.ToLower(all[j].Name)
	})

	if len(all) > 65 {
		all = all[:65]
	}

	usedRAM, totalRAM := querySystemMemory()
	cpuPct := sampleSystemCPUPercent()

	return &ProcessListResult{
		TotalProcesses: totalCount,
		UsedRAMBytes:   usedRAM,
		TotalRAMBytes:  totalRAM,
		CPUPercent:     cpuPct,
		Items:          all,
		Groups:         groups,
	}, nil
}

// KillProcessByPID terminates a process by PID safely.
func KillProcessByPID(ctx context.Context, pid int) (*UpgradeResult, error) {
	if pid <= 4 {
		return &UpgradeResult{Success: false, Message: "No se puede cerrar un proceso crítico del sistema."}, nil
	}
	selfPID := windows.GetCurrentProcessId()
	if uint32(pid) == selfPID {
		return &UpgradeResult{Success: false, Message: "No se puede finalizar el propio proceso de Weight."}, nil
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

// KillProcessByName terminates all processes with a given executable base name safely.
func KillProcessByName(ctx context.Context, appName string) (*UpgradeResult, error) {
	clean := strings.TrimSpace(strings.TrimSuffix(appName, ".exe"))
	if clean == "" {
		return &UpgradeResult{Success: false, Message: "Nombre de aplicación inválido."}, nil
	}
	lower := strings.ToLower(clean)
	protected := map[string]bool{
		"system": true, "csrss": true, "wininit": true, "winlogon": true,
		"services": true, "lsass": true, "smss": true, "svchost": true,
		"dwm": true, "explorer": true, "weight": true,
	}
	if protected[lower] {
		return &UpgradeResult{Success: false, Message: "Proceso protegido del sistema; ciérralo individualmente si es seguro."}, nil
	}
	cmd := hiddenCmd(ctx, "taskkill", "/IM", clean+".exe", "/F")
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &out
	if err := cmd.Run(); err != nil {
		return &UpgradeResult{Success: false, Message: "No se pudieron finalizar todas las instancias: " + strings.TrimSpace(out.String())}, nil
	}
	return &UpgradeResult{Success: true, Message: fmt.Sprintf("Todas las instancias de %s fueron finalizadas.", clean)}, nil
}

const (
	afInet                    = 2
	afInet6                   = 23
	tcpTableOwnerPIDListener  = 3
)

type mibTcprowOwnerPid struct {
	dwState      uint32
	dwLocalAddr  uint32
	dwLocalPort  uint32
	dwRemoteAddr uint32
	dwRemotePort uint32
	dwOwningPid  uint32
}

type mibTcp6rowOwnerPid struct {
	ucLocalAddr     [16]byte
	dwLocalScopeId  uint32
	dwLocalPort     uint32
	ucRemoteAddr    [16]byte
	dwRemoteScopeId uint32
	dwRemotePort    uint32
	dwState         uint32
	dwOwningPid     uint32
}

func ntohsPort(raw uint32) int {
	var b [2]byte
	b[0] = byte(raw)
	b[1] = byte(raw >> 8)
	return int(binary.BigEndian.Uint16(b[:]))
}

func mapPIDNamesAndPaths() map[int][2]string {
	res := make(map[int][2]string, 256)
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return res
	}
	defer windows.CloseHandle(snap)

	var pe windows.ProcessEntry32
	pe.Size = uint32(unsafe.Sizeof(pe))
	if err := windows.Process32First(snap, &pe); err != nil {
		return res
	}
	pathBuf := make([]uint16, 512)
	for {
		pid := int(pe.ProcessID)
		name := strings.TrimSuffix(windows.UTF16ToString(pe.ExeFile[:]), ".exe")
		exePath := ""
		if pid > 4 {
			if h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pe.ProcessID); err == nil {
				sz := uint32(len(pathBuf))
				if err := windows.QueryFullProcessImageName(h, 0, &pathBuf[0], &sz); err == nil && sz > 0 {
					exePath = windows.UTF16ToString(pathBuf[:sz])
				}
				_ = windows.CloseHandle(h)
			}
		}
		res[pid] = [2]string{name, exePath}
		if err := windows.Process32Next(snap, &pe); err != nil {
			break
		}
	}
	return res
}

// GetListeningPorts enumerates all local TCP/TCP6 LISTENING ports natively via iphlpapi.dll (<5ms).
func GetListeningPorts(_ context.Context) (*PortListResult, error) {
	start := time.Now()
	pidMap := mapPIDNamesAndPaths()

	var items []ListeningPortInfo
	seen := make(map[string]bool)

	// IPv4 listeners
	var sizeV4 uint32
	_, _, _ = procGetExtendedTcpTable.Call(0, uintptr(unsafe.Pointer(&sizeV4)), 1, afInet, tcpTableOwnerPIDListener, 0)
	if sizeV4 > 0 {
		buf := make([]byte, sizeV4)
		r1, _, _ := procGetExtendedTcpTable.Call(
			uintptr(unsafe.Pointer(&buf[0])),
			uintptr(unsafe.Pointer(&sizeV4)),
			1,
			afInet,
			tcpTableOwnerPIDListener,
			0,
		)
		if r1 == 0 && len(buf) >= 4 {
			count := binary.LittleEndian.Uint32(buf[:4])
			rowSize := uint32(unsafe.Sizeof(mibTcprowOwnerPid{}))
			for i := uint32(0); i < count; i++ {
				offset := 4 + i*rowSize
				if offset+rowSize > uint32(len(buf)) {
					break
				}
				row := (*mibTcprowOwnerPid)(unsafe.Pointer(&buf[offset]))
				port := ntohsPort(row.dwLocalPort)
				pid := int(row.dwOwningPid)
				var ipBytes [4]byte
				binary.LittleEndian.PutUint32(ipBytes[:], row.dwLocalAddr)
				ipStr := net.IP(ipBytes[:]).String()
				key := fmt.Sprintf("4:%s:%d:%d", ipStr, port, pid)
				if seen[key] {
					continue
				}
				seen[key] = true
				meta := pidMap[pid]
				pName := meta[0]
				if pName == "" {
					pName = "Sistema"
				}
				items = append(items, ListeningPortInfo{
					Port:         port,
					Protocol:     "TCP",
					LocalAddress: ipStr,
					PID:          pid,
					ProcessName:  pName,
					ProcessPath:  meta[1],
				})
			}
		}
	}

	// IPv6 listeners
	var sizeV6 uint32
	_, _, _ = procGetExtendedTcpTable.Call(0, uintptr(unsafe.Pointer(&sizeV6)), 1, afInet6, tcpTableOwnerPIDListener, 0)
	if sizeV6 > 0 {
		buf := make([]byte, sizeV6)
		r1, _, _ := procGetExtendedTcpTable.Call(
			uintptr(unsafe.Pointer(&buf[0])),
			uintptr(unsafe.Pointer(&sizeV6)),
			1,
			afInet6,
			tcpTableOwnerPIDListener,
			0,
		)
		if r1 == 0 && len(buf) >= 4 {
			count := binary.LittleEndian.Uint32(buf[:4])
			rowSize := uint32(unsafe.Sizeof(mibTcp6rowOwnerPid{}))
			for i := uint32(0); i < count; i++ {
				offset := 4 + i*rowSize
				if offset+rowSize > uint32(len(buf)) {
					break
				}
				row := (*mibTcp6rowOwnerPid)(unsafe.Pointer(&buf[offset]))
				port := ntohsPort(row.dwLocalPort)
				pid := int(row.dwOwningPid)
				ipStr := net.IP(row.ucLocalAddr[:]).String()
				key := fmt.Sprintf("6:%s:%d:%d", ipStr, port, pid)
				if seen[key] {
					continue
				}
				seen[key] = true
				meta := pidMap[pid]
				pName := meta[0]
				if pName == "" {
					pName = "Sistema"
				}
				items = append(items, ListeningPortInfo{
					Port:         port,
					Protocol:     "TCP6",
					LocalAddress: ipStr,
					PID:          pid,
					ProcessName:  pName,
					ProcessPath:  meta[1],
				})
			}
		}
	}

	sort.Slice(items, func(i, j int) bool {
		if items[i].Port != items[j].Port {
			return items[i].Port < items[j].Port
		}
		return items[i].Protocol < items[j].Protocol
	})

	return &PortListResult{
		TotalPorts: len(items),
		ElapsedMs:  time.Since(start).Milliseconds(),
		Items:      items,
	}, nil
}
