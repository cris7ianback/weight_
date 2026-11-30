//go:build windows

package main

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"golang.org/x/sys/windows"
)

// DevArtifactItem represents a heavy regenerable developer folder (node_modules, .venv, target, etc.) or WSL/Docker VHDX.
type DevArtifactItem struct {
	ID           string `json:"id"`
	ProjectName  string `json:"projectName"`
	ArtifactType string `json:"artifactType"` // e.g. "node_modules", ".venv", "target (Rust)", "WSL2/Docker VHDX"
	Ecosystem    string `json:"ecosystem"`    // "Node.js", "Python", "Rust", ".NET", "Contenedores"
	Path         string `json:"path"`
	ProjectPath  string `json:"projectPath"`
	Size         int64  `json:"size"`
	LastModTime  int64  `json:"lastModTime"`
	InactiveDays int    `json:"inactiveDays"`
	CanTrash     bool   `json:"canTrash"`
}

// DevProjectsScanResult summarizes all found dev artifacts and virtual disks.
type DevProjectsScanResult struct {
	ScannedRoots []string          `json:"scannedRoots"`
	TotalSize    int64             `json:"totalSize"`
	TotalItems   int               `json:"totalItems"`
	ElapsedMs    int64             `json:"elapsedMs"`
	Items        []DevArtifactItem `json:"items"`
}

// SystemSpaceItem represents a special hidden or OS-managed file/folder on C:\.
type SystemSpaceItem struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Path        string `json:"path"`
	Size        int64  `json:"size"`
	Description string `json:"description"`
	ActionID    string `json:"actionId"`    // "" | "disable_hibernation" | "open_explorer" | "clean_winold"
	ActionLabel string `json:"actionLabel"` // button text if actionable
	SafetyNote  string `json:"safetyNote"`
}

// SystemSpaceReport summarizes hidden Windows space consumers (hiberfil.sys, pagefile.sys, Windows.old, WSL2).
type SystemSpaceReport struct {
	TotalBytes         int64             `json:"totalBytes"`
	HibernationEnabled bool              `json:"hibernationEnabled"`
	ElapsedMs          int64             `json:"elapsedMs"`
	Items              []SystemSpaceItem `json:"items"`
}

// queryLockedFileSize reads exact file size via FindFirstFileW, which works even on locked files like hiberfil.sys and pagefile.sys.
func queryLockedFileSize(path string) (int64, bool) {
	ptr, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return 0, false
	}
	var fd windows.Win32finddata
	h, err := windows.FindFirstFile(ptr, &fd)
	if err != nil {
		return 0, false
	}
	_ = windows.FindClose(h)
	if fd.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY != 0 {
		return 0, false
	}
	sz := (int64(fd.FileSizeHigh) << 32) | int64(fd.FileSizeLow)
	return sz, sz > 0
}

func fileExistsInDir(dir, name string) bool {
	st, err := os.Stat(filepath.Join(dir, name))
	return err == nil && !st.IsDir()
}

func hasExtensionInDir(dir string, exts ...string) bool {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return false
	}
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		ext := strings.ToLower(filepath.Ext(e.Name()))
		for _, want := range exts {
			if ext == want {
				return true
			}
		}
	}
	return false
}

func classifyDevArtifactDir(parentDir, dirName string) (artifactLabel, ecosystem string, matched bool) {
	switch dirName {
	case "node_modules":
		if fileExistsInDir(parentDir, "package.json") {
			return "node_modules", "Node.js", true
		}
	case ".next":
		if fileExistsInDir(parentDir, "package.json") {
			return ".next (Next.js cache)", "Node.js", true
		}
	case ".nuxt":
		if fileExistsInDir(parentDir, "package.json") {
			return ".nuxt (Nuxt build)", "Node.js", true
		}
	case ".turbo":
		if fileExistsInDir(parentDir, "package.json") {
			return ".turbo (Turborepo)", "Node.js", true
		}
	case ".parcel-cache":
		return ".parcel-cache", "Node.js", true
	case ".venv", "venv":
		if fileExistsInDir(parentDir, "pyvenv.cfg") || fileExistsInDir(filepath.Join(parentDir, dirName), "pyvenv.cfg") {
			return dirName + " (Entorno Python)", "Python", true
		}
	case "target":
		if fileExistsInDir(parentDir, "Cargo.toml") {
			return "target (Compilación Rust)", "Rust", true
		}
	case ".gradle":
		if fileExistsInDir(parentDir, "build.gradle") || fileExistsInDir(parentDir, "build.gradle.kts") || fileExistsInDir(parentDir, "settings.gradle") || fileExistsInDir(parentDir, "settings.gradle.kts") {
			return ".gradle (Proyecto)", "Java / Android", true
		}
	case "obj":
		if hasExtensionInDir(parentDir, ".csproj", ".fsproj", ".vbproj", ".sln") {
			return "obj (.NET build)", ".NET", true
		}
	}
	return "", "", false
}

// ScanDevProjects searches common workspace roots (or a custom rootDir) for heavy dev build/dependency folders & WSL/Docker VHDX files.
func ScanDevProjects(ctx context.Context, customRoot string) (*DevProjectsScanResult, error) {
	start := time.Now()
	var roots []string

	if strings.TrimSpace(customRoot) != "" {
		clean := filepath.Clean(customRoot)
		if st, err := os.Stat(clean); err == nil && st.IsDir() {
			roots = append(roots, clean)
		}
	} else {
		home, _ := os.UserHomeDir()
		if home != "" {
			candidates := []string{
				filepath.Join(home, "Desktop"),
				filepath.Join(home, "Documents"),
				filepath.Join(home, "source"),
				filepath.Join(home, "repos"),
				filepath.Join(home, "projects"),
				filepath.Join(home, "Projects"),
				filepath.Join(home, "dev"),
				filepath.Join(home, "workspace"),
				filepath.Join(home, "code"),
			}
			seen := make(map[string]bool)
			for _, c := range candidates {
				norm := normalizePath(c)
				if seen[norm] {
					continue
				}
				if st, err := os.Stat(c); err == nil && st.IsDir() && !isReparsePoint(st) {
					seen[norm] = true
					roots = append(roots, c)
				}
			}
		}
	}

	type foundCandidate struct {
		projectName  string
		artifactType string
		ecosystem    string
		path         string
		projectPath  string
		modTime      int64
	}

	var candidates []foundCandidate
	seenArtifact := make(map[string]bool)

	skipWalkDirs := map[string]bool{
		".git":         true,
		"appdata":      true,
		"windows":      true,
		"program files": true,
		"program files (x86)": true,
		"$recycle.bin": true,
	}

	var walkSearch func(dir string, depth int)
	walkSearch = func(dir string, depth int) {
		if ctx.Err() != nil || depth > 6 {
			return
		}
		entries, err := os.ReadDir(dir)
		if err != nil {
			return
		}
		for _, e := range entries {
			if ctx.Err() != nil {
				return
			}
			if !e.IsDir() || e.Type()&os.ModeSymlink != 0 {
				continue
			}
			name := e.Name()
			if skipWalkDirs[strings.ToLower(name)] {
				continue
			}
			fi, err := e.Info()
			if err != nil || isReparsePoint(fi) {
				continue
			}
			full := filepath.Join(dir, name)
			if label, eco, ok := classifyDevArtifactDir(dir, name); ok {
				norm := normalizePath(full)
				if !seenArtifact[norm] {
					seenArtifact[norm] = true
					projMod := fi.ModTime().Unix()
					if pInfo, err := os.Stat(dir); err == nil && pInfo.ModTime().Unix() > projMod {
						projMod = pInfo.ModTime().Unix()
					}
					candidates = append(candidates, foundCandidate{
						projectName:  filepath.Base(dir),
						artifactType: label,
						ecosystem:    eco,
						path:         full,
						projectPath:  dir,
						modTime:      projMod,
					})
				}
				// Do not recurse inside node_modules / .venv / target
				continue
			}
			walkSearch(full, depth+1)
		}
	}

	for _, r := range roots {
		walkSearch(r, 0)
	}

	var items []DevArtifactItem
	var mu sync.Mutex
	var wg sync.WaitGroup
	sem := make(chan struct{}, 12)
	nowUnix := time.Now().Unix()

	for _, c := range candidates {
		c := c
		wg.Add(1)
		go func() {
			defer wg.Done()
			sem <- struct{}{}
			sz, _ := measureDirStats(ctx, c.path)
			<-sem
			if sz < 2*1024*1024 { // Only report >= 2 MB to keep results meaningful
				return
			}
			days := 0
			if c.modTime > 0 && nowUnix > c.modTime {
				days = int((nowUnix - c.modTime) / 86400)
			}
			mu.Lock()
			items = append(items, DevArtifactItem{
				ID:           normalizePath(c.path),
				ProjectName:  c.projectName,
				ArtifactType: c.artifactType,
				Ecosystem:    c.ecosystem,
				Path:         c.path,
				ProjectPath:  c.projectPath,
				Size:         sz,
				LastModTime:  c.modTime,
				InactiveDays: days,
				CanTrash:     true,
			})
			mu.Unlock()
		}()
	}

	// Also detect Docker Desktop / WSL2 virtual disks (ext4.vhdx) when doing general scan
	if strings.TrimSpace(customRoot) == "" {
		localApp := os.Getenv("LOCALAPPDATA")
		if localApp != "" {
			vhdxGlobPatterns := []string{
				filepath.Join(localApp, "Docker", "wsl", "*", "ext4.vhdx"),
				filepath.Join(localApp, "Docker", "wsl", "disk", "*.vhdx"),
				filepath.Join(localApp, "Packages", "*Linux*", "LocalState", "ext4.vhdx"),
				filepath.Join(localApp, "Packages", "*Ubuntu*", "LocalState", "ext4.vhdx"),
				filepath.Join(localApp, "Packages", "*Debian*", "LocalState", "ext4.vhdx"),
			}
			seenVHDX := make(map[string]bool)
			for _, pat := range vhdxGlobPatterns {
				matches, _ := filepath.Glob(pat)
				for _, m := range matches {
					norm := normalizePath(m)
					if seenVHDX[norm] {
						continue
					}
					seenVHDX[norm] = true
					if sz, ok := queryLockedFileSize(m); ok && sz >= 50*1024*1024 {
						label := "WSL2 Disco Virtual (ext4.vhdx)"
						if strings.Contains(strings.ToLower(m), "docker") {
							label = "Docker Desktop WSL2 (ext4.vhdx)"
						}
						items = append(items, DevArtifactItem{
							ID:           norm,
							ProjectName:  filepath.Base(filepath.Dir(m)),
							ArtifactType: label,
							Ecosystem:    "WSL2 / Docker",
							Path:         m,
							ProjectPath:  filepath.Dir(m),
							Size:         sz,
							CanTrash:     false, // Virtual disks shouldn't be trashed blindly; user can inspect/compact
						})
					}
				}
			}
		}
	}

	wg.Wait()

	sort.Slice(items, func(i, j int) bool {
		return items[i].Size > items[j].Size
	})

	var totalSize int64
	for _, it := range items {
		totalSize += it.Size
	}

	return &DevProjectsScanResult{
		ScannedRoots: roots,
		TotalSize:    totalSize,
		TotalItems:   len(items),
		ElapsedMs:    time.Since(start).Milliseconds(),
		Items:        items,
	}, nil
}

// GetSystemSpaceReport inspects hidden Windows OS space consumers on the system drive.
func GetSystemSpaceReport(ctx context.Context) (*SystemSpaceReport, error) {
	start := time.Now()
	sysDrive := os.Getenv("SystemDrive")
	if sysDrive == "" {
		sysDrive = "C:"
	}
	root := sysDrive + `\`

	var items []SystemSpaceItem
	hiberEnabled := false

	// 1. hiberfil.sys (Windows Hibernation & Fast Startup)
	hiberPath := filepath.Join(root, "hiberfil.sys")
	if sz, ok := queryLockedFileSize(hiberPath); ok {
		hiberEnabled = true
		items = append(items, SystemSpaceItem{
			ID:          "hiberfil",
			Name:        "Archivo de Hibernación (hiberfil.sys)",
			Path:        hiberPath,
			Size:        sz,
			Description: "Reserva memoria en disco para hibernar Windows e Inicio rápido. Si no usas hibernación en PC de escritorio, puedes desactivarla para recuperar este espacio al instante.",
			ActionID:    "disable_hibernation",
			ActionLabel: "Desactivar hibernación",
			SafetyNote:  "100% seguro vía comando oficial powercfg -h off",
		})
	}

	// 2. pagefile.sys (Virtual Memory)
	pagePath := filepath.Join(root, "pagefile.sys")
	if sz, ok := queryLockedFileSize(pagePath); ok {
		items = append(items, SystemSpaceItem{
			ID:          "pagefile",
			Name:        "Memoria Virtual / Archivo de Paginación (pagefile.sys)",
			Path:        pagePath,
			Size:        sz,
			Description: "Usado por Windows como respaldo de la memoria RAM para evitar cierres por falta de memoria. Se recomienda dejar que Windows lo gestione automáticamente.",
			SafetyNote:  "Gestionado por el sistema (no borrar)",
		})
	}

	// 3. swapfile.sys
	swapPath := filepath.Join(root, "swapfile.sys")
	if sz, ok := queryLockedFileSize(swapPath); ok {
		items = append(items, SystemSpaceItem{
			ID:          "swapfile",
			Name:        "Archivo Swap de Apps Modernas (swapfile.sys)",
			Path:        swapPath,
			Size:        sz,
			Description: "Archivo pequeño de intercambio gestionado por Windows para aplicaciones UWP/Store.",
			SafetyNote:  "Gestionado por el sistema",
		})
	}

	// 4. Windows.old (Previous Windows installation backup)
	winOldPath := filepath.Join(root, "Windows.old")
	if st, err := os.Stat(winOldPath); err == nil && st.IsDir() {
		sz, _ := measureDirStats(ctx, winOldPath)
		if sz > 0 {
			items = append(items, SystemSpaceItem{
				ID:          "windows_old",
				Name:        "Instalación anterior de Windows (Windows.old)",
				Path:        winOldPath,
				Size:        sz,
				Description: "Respaldo creado tras una gran actualización de Windows. Si tu sistema funciona bien, puedes limpiarlo desde Configuración → Almacenamiento → Archivos temporales.",
				ActionID:    "open_storage_settings",
				ActionLabel: "Abrir Sensor de almacenamiento",
				SafetyNote:  "Windows lo elimina automáticamente tras 10 días",
			})
		}
	}

	// 5. Windows Installer baseline cache (C:\Windows\Installer)
	winDir := os.Getenv("SystemRoot")
	if winDir == "" {
		winDir = filepath.Join(root, "Windows")
	}
	installerCache := filepath.Join(winDir, "Installer")
	if st, err := os.Stat(installerCache); err == nil && st.IsDir() {
		sz, _ := measureDirStats(ctx, installerCache)
		if sz > 50*1024*1024 {
			items = append(items, SystemSpaceItem{
				ID:          "win_installer",
				Name:        "Caché de paquetes MSI de Windows (C:\\Windows\\Installer)",
				Path:        installerCache,
				Size:        sz,
				Description: "Guarda los instaladores .msi necesarios para desinstalar o reparar programas instalados. No debe borrarse manualmente o fallarán los desinstaladores.",
				SafetyNote:  "Informativo — desinstala apps que no uses en la pestaña Programas",
			})
		}
	}

	sort.Slice(items, func(i, j int) bool {
		return items[i].Size > items[j].Size
	})

	var total int64
	for _, it := range items {
		total += it.Size
	}

	return &SystemSpaceReport{
		TotalBytes:         total,
		HibernationEnabled: hiberEnabled,
		ElapsedMs:          time.Since(start).Milliseconds(),
		Items:              items,
	}, nil
}

// SetHibernationEnabled toggles Windows hibernation (powercfg /hibernate on|off) via UAC elevation.
func SetHibernationEnabled(ctx context.Context, enable bool) (*UpgradeResult, error) {
	flag := "off"
	actionText := "desactivada"
	if enable {
		flag = "on"
		actionText = "activada"
	}

	launch := fmt.Sprintf(`Start-Process powercfg.exe -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '/hibernate','%s'`, flag)
	cmd := hiddenCmd(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", launch)
	if err := cmd.Run(); err != nil {
		return &UpgradeResult{
			Success: false,
			Message: "No se pudo cambiar la hibernación (se requieren permisos de administrador).",
		}, nil
	}

	return &UpgradeResult{
		Success: true,
		Message: fmt.Sprintf("Hibernación %s correctamente.", actionText),
	}, nil
}
