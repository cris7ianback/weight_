package main

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// FileEntry stores lightweight metadata for a direct file inside a directory.
type FileEntry struct {
	Name    string
	Size    int64
	ModTime int64
}

// DirNode represents a scanned directory in memory.
type DirNode struct {
	Name       string
	Path       string
	Parent     *DirNode
	TotalSize  int64
	FileCount  int64
	DirCount   int64
	ErrorCount int64
	ModTime    int64
	Subdirs    []*DirNode
	Files      []FileEntry
}

// ScanProgress is emitted periodically while scanning a drive or folder.
type ScanProgress struct {
	RootPath     string `json:"rootPath"`
	ScannedBytes int64  `json:"scannedBytes"`
	ScannedFiles int64  `json:"scannedFiles"`
	ScannedDirs  int64  `json:"scannedDirs"`
	ErrorCount   int64  `json:"errorCount"`
	CurrentPath  string `json:"currentPath"`
	ElapsedMs    int64  `json:"elapsedMs"`
}

// Breadcrumb represents one clickable segment in the current path bar.
type Breadcrumb struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

// CategoryStat represents file-type usage within a folder or drive.
type CategoryStat struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	Color     string  `json:"color"`
	Size      int64   `json:"size"`
	FileCount int64   `json:"fileCount"`
	Percent   float64 `json:"percent"`
}

// ItemView is a single row (folder or file) returned to the UI.
type ItemView struct {
	Name            string  `json:"name"`
	Path            string  `json:"path"`
	Size            int64   `json:"size"`
	IsDir           bool    `json:"isDir"`
	FileCount       int64   `json:"fileCount"`
	DirCount        int64   `json:"dirCount"`
	PercentOfParent float64 `json:"percentOfParent"`
	PercentOfRoot   float64 `json:"percentOfRoot"`
	ModTime         int64   `json:"modTime"`
	DeltaBytes      int64   `json:"deltaBytes"`
	HasDelta        bool    `json:"hasDelta"`
}

// FolderView is the view payload for the currently inspected directory.
type FolderView struct {
	Path           string         `json:"path"`
	Name           string         `json:"name"`
	ParentPath     string         `json:"parentPath"`
	RootPath       string         `json:"rootPath"`
	Breadcrumbs    []Breadcrumb   `json:"breadcrumbs"`
	TotalSize      int64          `json:"totalSize"`
	RootTotalSize  int64          `json:"rootTotalSize"`
	FileCount      int64          `json:"fileCount"`
	DirCount       int64          `json:"dirCount"`
	ErrorCount     int64          `json:"errorCount"`
	ElapsedMs      int64          `json:"elapsedMs"`
	Cancelled      bool           `json:"cancelled"`
	PrevScanAt     int64          `json:"prevScanAt"`
	RootDeltaBytes int64          `json:"rootDeltaBytes"`
	Categories     []CategoryStat `json:"categories"`
	Items          []ItemView     `json:"items"`
}

// ScanResult holds the completed tree and an O(1) lookup index by normalized path.
type ScanResult struct {
	Root         *DirNode
	Index        map[string]*DirNode
	ElapsedMs    int64
	Cancelled    bool
	PrevSnapshot *DiskSnapshot
}

func normalizePath(p string) string {
	clean := filepath.Clean(p)
	// Ensure drive roots like "C:" become "C:\"
	if len(clean) == 2 && clean[1] == ':' {
		clean += `\`
	}
	return strings.ToLower(clean)
}

func displayName(p string) string {
	clean := filepath.Clean(p)
	if len(clean) == 2 && clean[1] == ':' {
		return clean + `\`
	}
	if len(clean) == 3 && clean[1] == ':' && clean[2] == '\\' {
		return clean
	}
	base := filepath.Base(clean)
	if base == "" || base == "." {
		return clean
	}
	return base
}

// ScanDirectory performs a fast concurrent walk of rootPath.
func ScanDirectory(ctx context.Context, rootPath string, onProgress func(ScanProgress)) (*ScanResult, error) {
	cleanRoot := filepath.Clean(rootPath)
	if len(cleanRoot) == 2 && cleanRoot[1] == ':' {
		cleanRoot += `\`
	}

	start := time.Now()

	rootInfo, err := os.Lstat(cleanRoot)
	if err != nil {
		return nil, err
	}

	rootNode := &DirNode{
		Name:    displayName(cleanRoot),
		Path:    cleanRoot,
		ModTime: rootInfo.ModTime().Unix(),
	}

	var scannedBytes atomic.Int64
	var scannedFiles atomic.Int64
	var scannedDirs atomic.Int64
	var errorCount atomic.Int64
	var currentPathVal atomic.Value
	currentPathVal.Store(cleanRoot)

	// Periodic progress emitter
	doneProgress := make(chan struct{})
	if onProgress != nil {
		go func() {
			ticker := time.NewTicker(120 * time.Millisecond)
			defer ticker.Stop()
			for {
				select {
				case <-doneProgress:
					return
				case <-ticker.C:
					cp, _ := currentPathVal.Load().(string)
					onProgress(ScanProgress{
						RootPath:     cleanRoot,
						ScannedBytes: scannedBytes.Load(),
						ScannedFiles: scannedFiles.Load(),
						ScannedDirs:  scannedDirs.Load(),
						ErrorCount:   errorCount.Load(),
						CurrentPath:  cp,
						ElapsedMs:    time.Since(start).Milliseconds(),
					})
				}
			}
		}()
	}

	// Bounded concurrency semaphore for os.ReadDir calls
	maxWorkers := runtime.NumCPU() * 4
	if maxWorkers < 16 {
		maxWorkers = 16
	}
	if maxWorkers > 64 {
		maxWorkers = 64
	}
	sem := make(chan struct{}, maxWorkers)

	var wg sync.WaitGroup

	var walk func(node *DirNode)
	walk = func(node *DirNode) {
		defer wg.Done()

		if ctx.Err() != nil {
			return
		}

		// Acquire semaphore slot for reading this directory
		sem <- struct{}{}
		entries, err := os.ReadDir(node.Path)
		<-sem

		if err != nil {
			errorCount.Add(1)
			node.ErrorCount++
			return
		}

		scannedDirs.Add(1)
		currentPathVal.Store(node.Path)

		var subdirs []*DirNode
		var files []FileEntry

		for _, entry := range entries {
			if ctx.Err() != nil {
				break
			}

			name := entry.Name()
			fullPath := filepath.Join(node.Path, name)

			// Skip symlinks right away
			if entry.Type()&os.ModeSymlink != 0 {
				continue
			}

			info, infoErr := entry.Info()
			if infoErr != nil {
				errorCount.Add(1)
				node.ErrorCount++
				continue
			}

			// Skip Windows reparse points / NTFS junctions
			if isReparsePoint(info) {
				continue
			}

			if entry.IsDir() {
				child := &DirNode{
					Name:    name,
					Path:    fullPath,
					Parent:  node,
					ModTime: info.ModTime().Unix(),
				}
				subdirs = append(subdirs, child)
			} else {
				sz := info.Size()
				if sz < 0 {
					sz = 0
				}
				files = append(files, FileEntry{
					Name:    name,
					Size:    sz,
					ModTime: info.ModTime().Unix(),
				})
				scannedBytes.Add(sz)
				scannedFiles.Add(1)
			}
		}

		node.Subdirs = subdirs
		node.Files = files

		for _, child := range subdirs {
			if ctx.Err() != nil {
				break
			}
			wg.Add(1)
			// Launch goroutine if semaphore has headroom, otherwise recurse inline
			// to avoid spawning millions of idle goroutines.
			select {
			case sem <- struct{}{}:
				<-sem
				go walk(child)
			default:
				walk(child)
			}
		}
	}

	wg.Add(1)
	walk(rootNode)
	wg.Wait()
	close(doneProgress)

	// Aggregate totals bottom-up and build O(1) lookup index
	index := make(map[string]*DirNode, scannedDirs.Load()+1)
	var aggregate func(n *DirNode)
	aggregate = func(n *DirNode) {
		var totalSize int64
		var fileCount int64
		var dirCount int64
		var errCount = n.ErrorCount

		for _, f := range n.Files {
			totalSize += f.Size
			fileCount++
		}

		for _, sub := range n.Subdirs {
			aggregate(sub)
			totalSize += sub.TotalSize
			fileCount += sub.FileCount
			dirCount += 1 + sub.DirCount
			errCount += sub.ErrorCount
		}

		n.TotalSize = totalSize
		n.FileCount = fileCount
		n.DirCount = dirCount
		n.ErrorCount = errCount

		// Sort subdirs and files by size descending
		sort.Slice(n.Subdirs, func(i, j int) bool {
			return n.Subdirs[i].TotalSize > n.Subdirs[j].TotalSize
		})
		sort.Slice(n.Files, func(i, j int) bool {
			return n.Files[i].Size > n.Files[j].Size
		})

		index[normalizePath(n.Path)] = n
	}

	aggregate(rootNode)

	return &ScanResult{
		Root:      rootNode,
		Index:     index,
		ElapsedMs: time.Since(start).Milliseconds(),
		Cancelled: ctx.Err() != nil,
	}, nil
}

// BuildFolderView builds the sorted view for any directory in the scan result.
func (r *ScanResult) BuildFolderView(path string) *FolderView {
	node, ok := r.Index[normalizePath(path)]
	if !ok {
		node = r.Root
	}

	// Build breadcrumbs from root down to current node
	var chain []*DirNode
	for cur := node; cur != nil; cur = cur.Parent {
		chain = append(chain, cur)
	}
	breadcrumbs := make([]Breadcrumb, 0, len(chain))
	for i := len(chain) - 1; i >= 0; i-- {
		breadcrumbs = append(breadcrumbs, Breadcrumb{
			Name: chain[i].Name,
			Path: chain[i].Path,
		})
	}

	parentPath := ""
	if node.Parent != nil {
		parentPath = node.Parent.Path
	}

	items := make([]ItemView, 0, len(node.Subdirs)+len(node.Files))
	parentSize := node.TotalSize
	rootSize := r.Root.TotalSize

	calcPct := func(sz, total int64) float64 {
		if total <= 0 {
			return 0
		}
		return (float64(sz) / float64(total)) * 100
	}

	for _, sub := range node.Subdirs {
		var delta int64
		hasDelta := false
		if r.PrevSnapshot != nil && r.PrevSnapshot.FolderSizes != nil {
			if oldSz, exists := r.PrevSnapshot.FolderSizes[normalizePath(sub.Path)]; exists {
				delta = sub.TotalSize - oldSz
				hasDelta = delta != 0
			}
		}
		items = append(items, ItemView{
			Name:            sub.Name,
			Path:            sub.Path,
			Size:            sub.TotalSize,
			IsDir:           true,
			FileCount:       sub.FileCount,
			DirCount:        sub.DirCount,
			PercentOfParent: calcPct(sub.TotalSize, parentSize),
			PercentOfRoot:   calcPct(sub.TotalSize, rootSize),
			ModTime:         sub.ModTime,
			DeltaBytes:      delta,
			HasDelta:        hasDelta,
		})
	}

	for _, f := range node.Files {
		items = append(items, ItemView{
			Name:            f.Name,
			Path:            filepath.Join(node.Path, f.Name),
			Size:            f.Size,
			IsDir:           false,
			FileCount:       1,
			DirCount:        0,
			PercentOfParent: calcPct(f.Size, parentSize),
			PercentOfRoot:   calcPct(f.Size, rootSize),
			ModTime:         f.ModTime,
		})
	}

	// Sort combined list (folders + files) by size descending
	sort.Slice(items, func(i, j int) bool {
		if items[i].Size == items[j].Size {
			if items[i].IsDir != items[j].IsDir {
				return items[i].IsDir
			}
			return strings.ToLower(items[i].Name) < strings.ToLower(items[j].Name)
		}
		return items[i].Size > items[j].Size
	})

	var prevAt int64
	var rootDelta int64
	if r.PrevSnapshot != nil {
		prevAt = r.PrevSnapshot.Timestamp
		rootDelta = rootSize - r.PrevSnapshot.TotalSize
	}

	return &FolderView{
		Path:           node.Path,
		Name:           node.Name,
		ParentPath:     parentPath,
		RootPath:       r.Root.Path,
		Breadcrumbs:    breadcrumbs,
		TotalSize:      node.TotalSize,
		RootTotalSize:  rootSize,
		FileCount:      node.FileCount,
		DirCount:       node.DirCount,
		ErrorCount:     node.ErrorCount,
		ElapsedMs:      r.ElapsedMs,
		Cancelled:      r.Cancelled,
		PrevScanAt:     prevAt,
		RootDeltaBytes: rootDelta,
		Categories:     r.GetCategoryBreakdown(node.Path),
		Items:          items,
	}
}

func classifyFileCategory(fileName string) string {
	ext := strings.ToLower(filepath.Ext(fileName))
	switch ext {
	case ".mp4", ".mkv", ".avi", ".mov", ".webm", ".wmv", ".flv", ".m4v", ".m2ts", ".mts":
		return "videos"
	case ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".svg", ".heic", ".raw", ".cr2", ".nef", ".psd", ".ai", ".tif", ".tiff", ".ico":
		return "images"
	case ".iso", ".vhdx", ".vhd", ".vmdk", ".vdi", ".pak", ".vpk", ".wad", ".rom", ".nsp", ".xci":
		return "games_vms"
	case ".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".xz", ".tgz", ".zst", ".cab":
		return "archives"
	case ".mp3", ".flac", ".wav", ".ogg", ".m4a", ".aac", ".wma", ".opus":
		return "audio"
	case ".go", ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".py", ".rs", ".c", ".cpp", ".h", ".hpp", ".cs", ".java", ".kt", ".json", ".yaml", ".yml", ".toml", ".xml", ".html", ".css", ".scss", ".sql", ".sh", ".ps1":
		return "code"
	case ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".txt", ".md", ".csv", ".epub", ".rtf":
		return "docs"
	case ".exe", ".msi", ".msix", ".dll", ".sys", ".pdb", ".so", ".lib":
		return "apps"
	default:
		return "other"
	}
}

// GetCategoryBreakdown computes file-type distribution inside the given directory subtree in memory.
func (r *ScanResult) GetCategoryBreakdown(path string) []CategoryStat {
	if r == nil || r.Root == nil {
		return nil
	}
	node, ok := r.Index[normalizePath(path)]
	if !ok {
		node = r.Root
	}
	if node.TotalSize <= 0 {
		return nil
	}

	defs := []struct {
		id    string
		name  string
		color string
	}{
		{"videos", "Videos", "#3b82f6"},
		{"games_vms", "ISOs, VMs y Juegos", "#8b5cf6"},
		{"apps", "Apps y Binarios", "#ec4899"},
		{"archives", "Comprimidos", "#f59e0b"},
		{"images", "Imágenes y Diseño", "#10b981"},
		{"code", "Código y Datos", "#06b6d4"},
		{"docs", "Documentos", "#eab308"},
		{"audio", "Audio", "#f97316"},
		{"other", "Otros", "#71717a"},
	}

	sizes := make(map[string]int64, len(defs))
	counts := make(map[string]int64, len(defs))

	var walk func(n *DirNode)
	walk = func(n *DirNode) {
		for _, f := range n.Files {
			cat := classifyFileCategory(f.Name)
			sizes[cat] += f.Size
			counts[cat]++
		}
		for _, sub := range n.Subdirs {
			walk(sub)
		}
	}
	walk(node)

	var out []CategoryStat
	for _, d := range defs {
		sz := sizes[d.id]
		if sz <= 0 {
			continue
		}
		out = append(out, CategoryStat{
			ID:        d.id,
			Name:      d.name,
			Color:     d.color,
			Size:      sz,
			FileCount: counts[d.id],
			Percent:   (float64(sz) / float64(node.TotalSize)) * 100,
		})
	}

	sort.Slice(out, func(i, j int) bool {
		return out[i].Size > out[j].Size
	})
	return out
}

// RemovePaths updates the in-memory ScanResult tree immediately after files or folders are deleted/trashed.
func (r *ScanResult) RemovePaths(paths []string) {
	if r == nil || r.Root == nil || len(paths) == 0 {
		return
	}

	var dropSubtreeFromIndex func(n *DirNode)
	dropSubtreeFromIndex = func(n *DirNode) {
		delete(r.Index, normalizePath(n.Path))
		for _, sub := range n.Subdirs {
			dropSubtreeFromIndex(sub)
		}
	}

	for _, rawPath := range paths {
		if rawPath == "" {
			continue
		}
		norm := normalizePath(rawPath)

		// Case 1: Deleting a scanned directory
		if dirNode, ok := r.Index[norm]; ok && dirNode != r.Root && dirNode.Parent != nil {
			parent := dirNode.Parent
			removedSize := dirNode.TotalSize
			removedFiles := dirNode.FileCount
			removedDirs := 1 + dirNode.DirCount

			filtered := parent.Subdirs[:0]
			for _, s := range parent.Subdirs {
				if s != dirNode {
					filtered = append(filtered, s)
				}
			}
			parent.Subdirs = filtered
			dropSubtreeFromIndex(dirNode)

			for anc := parent; anc != nil; anc = anc.Parent {
				anc.TotalSize -= removedSize
				if anc.TotalSize < 0 {
					anc.TotalSize = 0
				}
				anc.FileCount -= removedFiles
				if anc.FileCount < 0 {
					anc.FileCount = 0
				}
				anc.DirCount -= removedDirs
				if anc.DirCount < 0 {
					anc.DirCount = 0
				}
				if anc.Parent != nil {
					sort.Slice(anc.Parent.Subdirs, func(i, j int) bool {
						return anc.Parent.Subdirs[i].TotalSize > anc.Parent.Subdirs[j].TotalSize
					})
				}
			}
			continue
		}

		// Case 2: Deleting an individual file inside a scanned directory
		parentNorm := normalizePath(filepath.Dir(rawPath))
		fileNameLower := strings.ToLower(filepath.Base(rawPath))
		if parentNode, ok := r.Index[parentNorm]; ok {
			idxFound := -1
			var removedSize int64
			for i, f := range parentNode.Files {
				if strings.ToLower(f.Name) == fileNameLower {
					idxFound = i
					removedSize = f.Size
					break
				}
			}
			if idxFound >= 0 {
				parentNode.Files = append(parentNode.Files[:idxFound], parentNode.Files[idxFound+1:]...)
				for anc := parentNode; anc != nil; anc = anc.Parent {
					anc.TotalSize -= removedSize
					if anc.TotalSize < 0 {
						anc.TotalSize = 0
					}
					anc.FileCount--
					if anc.FileCount < 0 {
						anc.FileCount = 0
					}
					if anc.Parent != nil {
						sort.Slice(anc.Parent.Subdirs, func(i, j int) bool {
							return anc.Parent.Subdirs[i].TotalSize > anc.Parent.Subdirs[j].TotalSize
						})
					}
				}
			}
		}
	}
}

// GetLargestFiles returns the top N largest individual files across the entire scanned tree.
func (r *ScanResult) GetLargestFiles(limit int) []ItemView {
	if limit <= 0 {
		limit = 100
	}
	rootSize := r.Root.TotalSize

	type fileRef struct {
		name    string
		dir     string
		size    int64
		modTime int64
	}

	var all []fileRef
	var collect func(n *DirNode)
	collect = func(n *DirNode) {
		for _, f := range n.Files {
			if f.Size > 0 {
				all = append(all, fileRef{
					name:    f.Name,
					dir:     n.Path,
					size:    f.Size,
					modTime: f.ModTime,
				})
			}
		}
		for _, sub := range n.Subdirs {
			collect(sub)
		}
	}
	collect(r.Root)

	sort.Slice(all, func(i, j int) bool {
		return all[i].size > all[j].size
	})
	if len(all) > limit {
		all = all[:limit]
	}

	maxSz := int64(0)
	if len(all) > 0 {
		maxSz = all[0].size
	}

	res := make([]ItemView, 0, len(all))
	for _, f := range all {
		pctRoot := 0.0
		if rootSize > 0 {
			pctRoot = (float64(f.size) / float64(rootSize)) * 100
		}
		pctRel := 0.0
		if maxSz > 0 {
			pctRel = (float64(f.size) / float64(maxSz)) * 100
		}
		res = append(res, ItemView{
			Name:            f.name,
			Path:            filepath.Join(f.dir, f.name),
			Size:            f.size,
			IsDir:           false,
			FileCount:       1,
			PercentOfParent: pctRel,
			PercentOfRoot:   pctRoot,
			ModTime:         f.modTime,
		})
	}
	return res
}

// GetOldLargeFiles returns large files (>= minBytes) not modified in at least olderThanDays days.
func (r *ScanResult) GetOldLargeFiles(limit int, minBytes int64, olderThanDays int) []ItemView {
	if limit <= 0 {
		limit = 100
	}
	if minBytes <= 0 {
		minBytes = 5 * 1024 * 1024 // 5 MB default
	}
	if olderThanDays <= 0 {
		olderThanDays = 365
	}
	cutoff := time.Now().AddDate(0, 0, -olderThanDays).Unix()
	rootSize := r.Root.TotalSize

	type fileRef struct {
		name    string
		dir     string
		size    int64
		modTime int64
	}

	var old []fileRef
	var collect func(n *DirNode)
	collect = func(n *DirNode) {
		for _, f := range n.Files {
			if f.Size >= minBytes && f.ModTime > 0 && f.ModTime <= cutoff {
				old = append(old, fileRef{
					name:    f.Name,
					dir:     n.Path,
					size:    f.Size,
					modTime: f.ModTime,
				})
			}
		}
		for _, sub := range n.Subdirs {
			collect(sub)
		}
	}
	collect(r.Root)

	sort.Slice(old, func(i, j int) bool {
		return old[i].size > old[j].size
	})
	if len(old) > limit {
		old = old[:limit]
	}

	maxSz := int64(0)
	if len(old) > 0 {
		maxSz = old[0].size
	}

	res := make([]ItemView, 0, len(old))
	for _, f := range old {
		pctRoot := 0.0
		if rootSize > 0 {
			pctRoot = (float64(f.size) / float64(rootSize)) * 100
		}
		pctRel := 0.0
		if maxSz > 0 {
			pctRel = (float64(f.size) / float64(maxSz)) * 100
		}
		res = append(res, ItemView{
			Name:            f.name,
			Path:            filepath.Join(f.dir, f.name),
			Size:            f.size,
			IsDir:           false,
			FileCount:       1,
			PercentOfParent: pctRel,
			PercentOfRoot:   pctRoot,
			ModTime:         f.modTime,
		})
	}
	return res
}

// GetEmptyDirs returns empty directories (0 files and 0 total size) across the scanned tree.
func (r *ScanResult) GetEmptyDirs(limit int) []ItemView {
	if limit <= 0 {
		limit = 200
	}
	var empty []ItemView
	var collect func(n *DirNode)
	collect = func(n *DirNode) {
		if len(empty) >= limit {
			return
		}
		if n != r.Root && n.FileCount == 0 && n.DirCount == 0 && n.ErrorCount == 0 {
			empty = append(empty, ItemView{
				Name:    n.Name,
				Path:    n.Path,
				Size:    0,
				IsDir:   true,
				ModTime: n.ModTime,
			})
			return
		}
		for _, sub := range n.Subdirs {
			collect(sub)
		}
	}
	collect(r.Root)
	return empty
}

// SearchGlobal searches all files and directories in the scanned tree by name substring or wildcard (*.mp4).
func (r *ScanResult) SearchGlobal(query string, limit int) []ItemView {
	q := strings.ToLower(strings.TrimSpace(query))
	if q == "" {
		return []ItemView{}
	}
	if limit <= 0 {
		limit = 200
	}

	isExtGlob := strings.HasPrefix(q, "*.")
	extTarget := ""
	if isExtGlob {
		extTarget = q[1:]
	}
	hasWildcard := !isExtGlob && (strings.Contains(q, "*") || strings.Contains(q, "?"))

	matches := func(name string) bool {
		lower := strings.ToLower(name)
		if isExtGlob {
			return strings.HasSuffix(lower, extTarget)
		}
		if hasWildcard {
			ok, _ := filepath.Match(q, lower)
			return ok
		}
		return strings.Contains(lower, q)
	}

	var found []ItemView
	rootSize := r.Root.TotalSize

	var walk func(n *DirNode)
	walk = func(n *DirNode) {
		if n != r.Root && matches(n.Name) {
			found = append(found, ItemView{
				Name:      n.Name,
				Path:      n.Path,
				Size:      n.TotalSize,
				IsDir:     true,
				FileCount: n.FileCount,
				DirCount:  n.DirCount,
				ModTime:   n.ModTime,
			})
		}
		for _, f := range n.Files {
			if matches(f.Name) {
				found = append(found, ItemView{
					Name:      f.Name,
					Path:      filepath.Join(n.Path, f.Name),
					Size:      f.Size,
					IsDir:     false,
					FileCount: 1,
					ModTime:   f.ModTime,
				})
			}
		}
		for _, sub := range n.Subdirs {
			walk(sub)
		}
	}
	walk(r.Root)

	sort.Slice(found, func(i, j int) bool {
		return found[i].Size > found[j].Size
	})
	if len(found) > limit {
		found = found[:limit]
	}

	maxSz := int64(0)
	if len(found) > 0 {
		maxSz = found[0].Size
	}
	for i := range found {
		if maxSz > 0 {
			found[i].PercentOfParent = (float64(found[i].Size) / float64(maxSz)) * 100
		}
		if rootSize > 0 {
			found[i].PercentOfRoot = (float64(found[i].Size) / float64(rootSize)) * 100
		}
	}
	return found
}
