package main

import (
	"context"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// JunkItem represents a single cleanable folder, file, or special target (like Recycle Bin).
type JunkItem struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Path       string `json:"path"`
	Size       int64  `json:"size"`
	FileCount  int64  `json:"fileCount"`
	IsDir      bool   `json:"isDir"`
	IsSpecial  bool   `json:"isSpecial"` // e.g., Recycle Bin
	SafeDelete bool   `json:"safeDelete"`
	Reason     string `json:"reason"`
	ModTime    int64  `json:"modTime"`
}

// JunkCategory groups related junk items together.
type JunkCategory struct {
	ID          string     `json:"id"`
	Name        string     `json:"name"`
	Description string     `json:"description"`
	Safety      string     `json:"safety"` // "safe" or "review"
	TotalSize   int64      `json:"totalSize"`
	FileCount   int64      `json:"fileCount"`
	Items       []JunkItem `json:"items"`
}

// JunkScanResult is the full report returned to the UI.
type JunkScanResult struct {
	TotalSize  int64          `json:"totalSize"`
	TotalFiles int64          `json:"totalFiles"`
	ElapsedMs  int64          `json:"elapsedMs"`
	Categories []JunkCategory `json:"categories"`
}

// CleanRequest specifies which paths (and/or recycle bin) to clean.
type CleanRequest struct {
	Paths             []string `json:"paths"`
	EmptyRecycleBin   bool     `json:"emptyRecycleBin"`
	SendToRecycleBin  bool     `json:"sendToRecycleBin"`
}

// CleanResult summarizes what was cleaned.
type CleanResult struct {
	FreedBytes   int64    `json:"freedBytes"`
	DeletedItems int      `json:"deletedItems"`
	SkippedItems int      `json:"skippedItems"`
	Errors       []string `json:"errors"`
}

type junkTarget struct {
	categoryID string
	name       string
	path       string
	reason     string
	safeDelete bool
}

// measureDirStats quickly computes total size and file count of a directory.
func measureDirStats(ctx context.Context, root string) (int64, int64) {
	info, err := os.Lstat(root)
	if err != nil || !info.IsDir() || isReparsePoint(info) {
		return 0, 0
	}

	var totalSize int64
	var fileCount int64

	var walk func(p string)
	walk = func(p string) {
		if ctx.Err() != nil {
			return
		}
		entries, err := os.ReadDir(p)
		if err != nil {
			return
		}
		for _, e := range entries {
			if ctx.Err() != nil {
				return
			}
			if e.Type()&os.ModeSymlink != 0 {
				continue
			}
			fi, err := e.Info()
			if err != nil || isReparsePoint(fi) {
				continue
			}
			full := filepath.Join(p, e.Name())
			if e.IsDir() {
				walk(full)
			} else {
				sz := fi.Size()
				if sz > 0 {
					totalSize += sz
				}
				fileCount++
			}
		}
	}

	walk(root)
	return totalSize, fileCount
}

// ScanJunkFiles inspects common Windows temporary, cache, developer, and leftover locations.
func ScanJunkFiles(ctx context.Context) (*JunkScanResult, error) {
	start := time.Now()

	homeDir, _ := os.UserHomeDir()
	localAppData := os.Getenv("LOCALAPPDATA")
	appData := os.Getenv("APPDATA")
	tempDir := os.Getenv("TEMP")
	winDir := os.Getenv("SystemRoot")
	if winDir == "" {
		winDir = `C:\Windows`
	}

	categories := []*JunkCategory{
		{
			ID:          "recycle",
			Name:        "Papelera de reciclaje",
			Description: "Archivos que ya eliminaste pero siguen ocupando espacio en disco.",
			Safety:      "safe",
		},
		{
			ID:          "temp",
			Name:        "Archivos temporales",
			Description: "Temporales de Windows, aplicaciones y reportes de errores.",
			Safety:      "safe",
		},
		{
			ID:          "browsers",
			Name:        "Caché de navegadores",
			Description: "Archivos temporales de Chrome, Edge, Brave y Firefox (no borra contraseñas ni historial).",
			Safety:      "safe",
		},
		{
			ID:          "dev",
			Name:        "Caché de desarrollo y paquetes",
			Description: "Cachés regenerables de npm, pip, Go, NuGet, Gradle, Yarn y pnpm.",
			Safety:      "safe",
		},
		{
			ID:          "apps_games",
			Name:        "Caché de juegos y aplicaciones",
			Description: "Cachés regenerables de Steam, Epic Games, Spotify, NVIDIA Shaders y apps de mensajería.",
			Safety:      "safe",
		},
		{
			ID:          "installers",
			Name:        "Instaladores y archivos residuales",
			Description: "Instaladores (.exe, .msi) antiguos en Descargas y archivos .tmp/.log/.dmp grandes.",
			Safety:      "review",
		},
	}

	catMap := make(map[string]*JunkCategory, len(categories))
	for _, c := range categories {
		catMap[c.ID] = c
	}

	// Build candidate folder targets
	var targets []junkTarget
	seenPaths := make(map[string]bool)
	addTarget := func(catID, name, p, reason string, safe bool) {
		if p == "" {
			return
		}
		norm := normalizePath(p)
		if seenPaths[norm] {
			return
		}
		if st, err := os.Stat(p); err != nil || !st.IsDir() {
			return
		}
		seenPaths[norm] = true
		targets = append(targets, junkTarget{
			categoryID: catID,
			name:       name,
			path:       p,
			reason:     reason,
			safeDelete: safe,
		})
	}

	// 1. Temporary & Windows caches
	addTarget("temp", "Temporales del usuario", tempDir, "Archivos temporales de aplicaciones", true)
	if localAppData != "" {
		addTarget("temp", "LocalAppData Temp", filepath.Join(localAppData, "Temp"), "Archivos temporales locales", true)
		addTarget("temp", "Caché de DirectX / Shaders", filepath.Join(localAppData, "D3DSCache"), "Caché regenerable de shaders gráficos", true)
		addTarget("temp", "Volcados de errores (CrashDumps)", filepath.Join(localAppData, "CrashDumps"), "Reportes de cierres inesperados", true)
		addTarget("temp", "Reportes de errores de Windows", filepath.Join(localAppData, "Microsoft", "Windows", "WER"), "Logs de errores de Windows", true)
		addTarget("temp", "Caché de Windows INetCache", filepath.Join(localAppData, "Microsoft", "Windows", "INetCache"), "Caché temporal de red de Windows", true)
	}
	addTarget("temp", "Temporales de Windows", filepath.Join(winDir, "Temp"), "Archivos temporales del sistema", true)
	addTarget("temp", "Descargas de Windows Update", filepath.Join(winDir, "SoftwareDistribution", "Download"), "Instaladores antiguos de actualizaciones", true)

	// 2. Browser caches (Chromium-based + Firefox)
	if localAppData != "" {
		chromiumBrowsers := []struct {
			name string
			base string
		}{
			{"Google Chrome", filepath.Join(localAppData, "Google", "Chrome", "User Data")},
			{"Microsoft Edge", filepath.Join(localAppData, "Microsoft", "Edge", "User Data")},
			{"Brave", filepath.Join(localAppData, "BraveSoftware", "Brave-Browser", "User Data")},
			{"Vivaldi", filepath.Join(localAppData, "Vivaldi", "User Data")},
		}
		for _, b := range chromiumBrowsers {
			entries, err := os.ReadDir(b.base)
			if err != nil {
				continue
			}
			for _, e := range entries {
				if !e.IsDir() {
					continue
				}
				prof := e.Name()
				if prof == "Default" || strings.HasPrefix(prof, "Profile ") {
					addTarget("browsers", b.name+" ("+prof+") — Caché", filepath.Join(b.base, prof, "Cache"), "Caché web de navegador", true)
					addTarget("browsers", b.name+" ("+prof+") — Code Cache", filepath.Join(b.base, prof, "Code Cache"), "Caché de scripts compilados", true)
					addTarget("browsers", b.name+" ("+prof+") — GPUCache", filepath.Join(b.base, prof, "GPUCache"), "Caché gráfica del navegador", true)
				}
			}
		}

		// Firefox profiles
		ffBase := filepath.Join(localAppData, "Mozilla", "Firefox", "Profiles")
		if entries, err := os.ReadDir(ffBase); err == nil {
			for _, e := range entries {
				if e.IsDir() {
					addTarget("browsers", "Firefox ("+e.Name()+") — Caché", filepath.Join(ffBase, e.Name(), "cache2"), "Caché web de Firefox", true)
				}
			}
		}
	}

	// 3. Developer & package manager caches
	if localAppData != "" {
		addTarget("dev", "npm cache", filepath.Join(localAppData, "npm-cache"), "Caché de paquetes de Node/npm", true)
		addTarget("dev", "pip cache", filepath.Join(localAppData, "pip", "Cache"), "Caché de paquetes de Python", true)
		addTarget("dev", "Go build cache", filepath.Join(localAppData, "go-build"), "Caché de compilación de Go", true)
		addTarget("dev", "Yarn cache", filepath.Join(localAppData, "Yarn", "Cache"), "Caché de paquetes Yarn", true)
		addTarget("dev", "pnpm store", filepath.Join(localAppData, "pnpm", "store"), "Almacén de caché de pnpm", true)
		addTarget("dev", "uv cache", filepath.Join(localAppData, "uv", "cache"), "Caché de paquetes Python uv", true)
		addTarget("dev", "NuGet HTTP cache", filepath.Join(localAppData, "NuGet", "v3-cache"), "Caché HTTP de paquetes .NET", true)
	}
	if appData != "" {
		addTarget("dev", "npm cache (Roaming)", filepath.Join(appData, "npm-cache"), "Caché de paquetes de Node/npm", true)
		addTarget("dev", "Discord caché", filepath.Join(appData, "discord", "Cache"), "Caché de imágenes y archivos de Discord", true)
		addTarget("dev", "Discord Code Cache", filepath.Join(appData, "discord", "Code Cache"), "Caché de scripts de Discord", true)
		addTarget("dev", "VS Code CachedData", filepath.Join(appData, "Code", "CachedData"), "Caché regenerable de VS Code", true)
	}
	if homeDir != "" {
		addTarget("dev", "Gradle caches", filepath.Join(homeDir, ".gradle", "caches"), "Caché de compilación Gradle", true)
		addTarget("dev", "Maven repository", filepath.Join(homeDir, ".m2", "repository"), "Caché local de artefactos Maven", true)
	}

	// 4. Gaming & heavy desktop app caches
	if localAppData != "" {
		addTarget("apps_games", "NVIDIA DXCache", filepath.Join(localAppData, "NVIDIA", "DXCache"), "Caché regenerable de shaders DirectX de NVIDIA", true)
		addTarget("apps_games", "NVIDIA GLCache", filepath.Join(localAppData, "NVIDIA", "GLCache"), "Caché regenerable OpenGL de NVIDIA", true)
		addTarget("apps_games", "AMD DxCache", filepath.Join(localAppData, "AMD", "DxCache"), "Caché regenerable de shaders AMD", true)
		addTarget("apps_games", "Spotify Storage", filepath.Join(localAppData, "Spotify", "Storage"), "Caché de música descargada temporalmente por Spotify", true)
		addTarget("apps_games", "Spotify Data", filepath.Join(localAppData, "Spotify", "Data"), "Caché local de Spotify", true)
		addTarget("apps_games", "Epic Games WebCache", filepath.Join(localAppData, "EpicGamesLauncher", "Saved", "webcache"), "Caché web de Epic Games Launcher", true)
		addTarget("apps_games", "Epic Games WebCache (4430)", filepath.Join(localAppData, "EpicGamesLauncher", "Saved", "webcache_4430"), "Caché web de Epic Games Launcher", true)
		addTarget("apps_games", "Steam HTML Cache", filepath.Join(localAppData, "Steam", "htmlcache"), "Caché web de la tienda de Steam", true)
	}
	if appData != "" {
		addTarget("apps_games", "Telegram Desktop caché", filepath.Join(appData, "Telegram Desktop", "tdata", "user_data"), "Caché local de fotos y archivos de Telegram", true)
	}
	// Steam Program Files caches
	addTarget("apps_games", "Steam Shader Cache", `C:\Program Files (x86)\Steam\steamapps\shadercache`, "Caché de shaders compilados de Steam", true)
	addTarget("apps_games", "Steam Descargas temporales", `C:\Program Files (x86)\Steam\steamapps\downloading`, "Archivos temporales de descargas incompletas de Steam", true)
	addTarget("apps_games", "Steam HTTP Cache", `C:\Program Files (x86)\Steam\appcache\httpcache`, "Caché HTTP de Steam", true)

	// Measure all directory targets in parallel
	var mu sync.Mutex
	var wg sync.WaitGroup

	// Query Recycle Bin in parallel
	wg.Add(1)
	go func() {
		defer wg.Done()
		sz, cnt, err := queryRecycleBin()
		if err == nil && (sz > 0 || cnt > 0) {
			mu.Lock()
			cat := catMap["recycle"]
			cat.Items = append(cat.Items, JunkItem{
				ID:         "recycle-bin",
				Name:       "Papelera de reciclaje de Windows",
				Path:       "recycle://all",
				Size:       sz,
				FileCount:  cnt,
				IsDir:      true,
				IsSpecial:  true,
				SafeDelete: true,
				Reason:     "Archivos eliminados esperando vaciado definitivo",
			})
			cat.TotalSize += sz
			cat.FileCount += cnt
			mu.Unlock()
		}
	}()

	// Measure each folder target
	for _, t := range targets {
		t := t
		wg.Add(1)
		go func() {
			defer wg.Done()
			sz, cnt := measureDirStats(ctx, t.path)
			if sz < 1024 && cnt == 0 {
				return
			}
			mu.Lock()
			cat := catMap[t.categoryID]
			cat.Items = append(cat.Items, JunkItem{
				ID:         normalizePath(t.path),
				Name:       t.name,
				Path:       t.path,
				Size:       sz,
				FileCount:  cnt,
				IsDir:      true,
				SafeDelete: t.safeDelete,
				Reason:     t.reason,
			})
			cat.TotalSize += sz
			cat.FileCount += cnt
			mu.Unlock()
		}()
	}

	// Scan Downloads folder for installers (.exe, .msi, .msix, .iso) and junk extensions (.tmp, .bak, .dmp, .crdownload)
	if homeDir != "" {
		downloadsDir := filepath.Join(homeDir, "Downloads")
		wg.Add(1)
		go func() {
			defer wg.Done()
			entries, err := os.ReadDir(downloadsDir)
			if err != nil {
				return
			}
			junkExts := map[string]string{
				".exe":        "Instalador descargado en Descargas",
				".msi":        "Paquete instalador (.msi) en Descargas",
				".msix":       "Paquete instalador (.msix) en Descargas",
				".tmp":        "Archivo temporal incompleto",
				".crdownload": "Descarga incompleta de navegador",
				".part":       "Descarga incompleta",
				".bak":        "Archivo de respaldo (.bak)",
				".old":        "Archivo antiguo (.old)",
				".dmp":        "Archivo de volcado de memoria (.dmp)",
				".log":        "Archivo de registro (.log)",
			}

			var found []JunkItem
			var sumSize int64
			for _, e := range entries {
				if e.IsDir() || e.Type()&os.ModeSymlink != 0 {
					continue
				}
				ext := strings.ToLower(filepath.Ext(e.Name()))
				reason, ok := junkExts[ext]
				if !ok {
					continue
				}
				fi, err := e.Info()
				if err != nil || fi.Size() <= 0 {
					continue
				}
				// Skip tiny .log files (< 1 MB)
				if ext == ".log" && fi.Size() < 1024*1024 {
					continue
				}
				full := filepath.Join(downloadsDir, e.Name())
				found = append(found, JunkItem{
					ID:         normalizePath(full),
					Name:       e.Name(),
					Path:       full,
					Size:       fi.Size(),
					FileCount:  1,
					IsDir:      false,
					SafeDelete: false,
					Reason:     reason,
					ModTime:    fi.ModTime().Unix(),
				})
				sumSize += fi.Size()
			}

			if len(found) > 0 {
				mu.Lock()
				cat := catMap["installers"]
				cat.Items = append(cat.Items, found...)
				cat.TotalSize += sumSize
				cat.FileCount += int64(len(found))
				mu.Unlock()
			}
		}()
	}

	wg.Wait()

	// Sort items within each category and assemble final categories
	var finalCategories []JunkCategory
	var totalSize int64
	var totalFiles int64

	for _, c := range categories {
		if len(c.Items) == 0 {
			continue
		}
		sort.Slice(c.Items, func(i, j int) bool {
			return c.Items[i].Size > c.Items[j].Size
		})
		totalSize += c.TotalSize
		totalFiles += c.FileCount
		finalCategories = append(finalCategories, *c)
	}

	sort.Slice(finalCategories, func(i, j int) bool {
		return finalCategories[i].TotalSize > finalCategories[j].TotalSize
	})

	return &JunkScanResult{
		TotalSize:  totalSize,
		TotalFiles: totalFiles,
		ElapsedMs:  time.Since(start).Milliseconds(),
		Categories: finalCategories,
	}, nil
}

// cleanDirectoryContents removes files and subdirectories inside dirPath, keeping dirPath itself intact.
func cleanDirectoryContents(dirPath string) (freed int64, deleted int, skipped int) {
	entries, err := os.ReadDir(dirPath)
	if err != nil {
		return 0, 0, 1
	}

	for _, e := range entries {
		full := filepath.Join(dirPath, e.Name())
		fi, err := e.Info()
		if err != nil {
			skipped++
			continue
		}
		if e.IsDir() {
			subSize, _ := measureDirStats(context.Background(), full)
			if err := os.RemoveAll(full); err != nil {
				// Some files inside might be locked; try best-effort recursive clean
				subFreed, subDel, subSkip := cleanDirectoryContents(full)
				freed += subFreed
				deleted += subDel
				skipped += subSkip
				_ = os.Remove(full)
			} else {
				freed += subSize
				deleted++
			}
		} else {
			sz := fi.Size()
			if err := os.Remove(full); err != nil {
				skipped++
			} else {
				if sz > 0 {
					freed += sz
				}
				deleted++
			}
		}
	}
	return freed, deleted, skipped
}

// CleanJunkItems cleans the user-selected junk items safely.
func CleanJunkItems(req CleanRequest) *CleanResult {
	res := &CleanResult{}

	if req.EmptyRecycleBin {
		sz, cnt, _ := queryRecycleBin()
		if err := emptyRecycleBin(); err != nil {
			res.Errors = append(res.Errors, "Papelera: "+err.Error())
		} else {
			res.FreedBytes += sz
			res.DeletedItems += int(cnt)
		}
	}

	for _, p := range req.Paths {
		if p == "" || strings.HasPrefix(p, "recycle://") {
			continue
		}
		info, err := os.Stat(p)
		if err != nil {
			res.SkippedItems++
			continue
		}

		if info.IsDir() {
			// For cache/temp directories, clean contents without deleting the root cache folder itself
			freed, del, skip := cleanDirectoryContents(p)
			res.FreedBytes += freed
			res.DeletedItems += del
			res.SkippedItems += skip
		} else {
			sz := info.Size()
			if req.SendToRecycleBin {
				if err := moveToRecycleBin(p); err != nil {
					res.SkippedItems++
					res.Errors = append(res.Errors, filepath.Base(p)+": "+err.Error())
				} else {
					res.FreedBytes += sz
					res.DeletedItems++
				}
			} else {
				if err := os.Remove(p); err != nil {
					res.SkippedItems++
					res.Errors = append(res.Errors, filepath.Base(p)+": "+err.Error())
				} else {
					res.FreedBytes += sz
					res.DeletedItems++
				}
			}
		}
	}

	return res
}

// MoveItemsToRecycleBin moves selected files OR entire folders (such as empty dirs, leftovers, or node_modules) to the Windows Recycle Bin.
func MoveItemsToRecycleBin(ctx context.Context, paths []string) *CleanResult {
	res := &CleanResult{}
	for _, raw := range paths {
		clean := filepath.Clean(strings.TrimSpace(raw))
		if clean == "" || clean == "." || strings.HasPrefix(clean, "recycle://") {
			continue
		}
		// Never allow trashing a drive root like C:\
		if len(clean) <= 3 && strings.Contains(clean, ":") {
			res.SkippedItems++
			continue
		}
		info, err := os.Stat(clean)
		if err != nil {
			res.SkippedItems++
			continue
		}
		var sz int64
		if info.IsDir() {
			sz, _ = measureDirStats(ctx, clean)
		} else {
			sz = info.Size()
		}
		if err := moveToRecycleBin(clean); err != nil {
			res.SkippedItems++
			res.Errors = append(res.Errors, filepath.Base(clean)+": "+err.Error())
		} else {
			res.FreedBytes += sz
			res.DeletedItems++
		}
	}
	return res
}
