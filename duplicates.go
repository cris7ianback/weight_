package main

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	// Default minimum size for duplicate detection (10 KB) to avoid noisy tiny files.
	defaultMinDuplicateSize = 10 * 1024
	partialHashChunkSize    = 8 * 1024
)

// DuplicateFile represents one concrete file belonging to a duplicate group.
type DuplicateFile struct {
	Name    string `json:"name"`
	Path    string `json:"path"`
	Dir     string `json:"dir"`
	ModTime int64  `json:"modTime"`
}

// DuplicateGroup represents a set of byte-identical files.
type DuplicateGroup struct {
	ID          string          `json:"id"`
	Size        int64           `json:"size"`
	WastedBytes int64           `json:"wastedBytes"`
	Count       int             `json:"count"`
	Category    string          `json:"category"` // "images" | "videos" | "docs" | "archives" | "audio" | "code" | "apps" | "other"
	IsImage     bool            `json:"isImage"`
	Files       []DuplicateFile `json:"files"`
}

// DuplicateScanResult is the full duplicate analysis report.
type DuplicateScanResult struct {
	RootPath            string           `json:"rootPath"`
	TotalGroups         int              `json:"totalGroups"`
	TotalDuplicateFiles int              `json:"totalDuplicateFiles"`
	TotalWastedBytes    int64            `json:"totalWastedBytes"`
	ElapsedMs           int64            `json:"elapsedMs"`
	Groups              []DuplicateGroup `json:"groups"`
}

type candidateFile struct {
	name    string
	path    string
	dir     string
	size    int64
	modTime int64
}

// computePartialHash hashes the first 8KB and last 8KB (plus size) of a file.
func computePartialHash(path string, size int64) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()

	h := sha256.New()
	buf := make([]byte, partialHashChunkSize)

	n, err := io.ReadFull(f, buf)
	if err != nil && err != io.EOF && err != io.ErrUnexpectedEOF {
		return "", err
	}
	h.Write(buf[:n])

	if size > partialHashChunkSize {
		offset := size - partialHashChunkSize
		if offset < int64(n) {
			offset = int64(n)
		}
		if _, err := f.Seek(offset, io.SeekStart); err == nil {
			n2, err2 := io.ReadFull(f, buf)
			if err2 == nil || err2 == io.EOF || err2 == io.ErrUnexpectedEOF {
				h.Write(buf[:n2])
			}
		}
	}

	return hex.EncodeToString(h.Sum(nil)), nil
}

// computeFullHash computes the full SHA-256 hash of a file.
func computeFullHash(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()

	h := sha256.New()
	buf := make([]byte, 64*1024)
	if _, err := io.CopyBuffer(h, f, buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// FindDuplicatesInResult runs a fast 3-stage duplicate finder on an existing ScanResult:
// 1) Group by exact file size (in-memory, zero I/O)
// 2) Partial SHA-256 hash (first + last 8KB)
// 3) Full SHA-256 hash (concurrent worker pool)
func FindDuplicatesInResult(ctx context.Context, scan *ScanResult, minSize int64) (*DuplicateScanResult, error) {
	start := time.Now()
	if minSize <= 0 {
		minSize = defaultMinDuplicateSize
	}

	// Stage 1: Group files by exact size from the in-memory tree
	bySize := make(map[int64][]candidateFile)
	var collect func(n *DirNode)
	collect = func(n *DirNode) {
		for _, f := range n.Files {
			if f.Size >= minSize {
				bySize[f.Size] = append(bySize[f.Size], candidateFile{
					name:    f.Name,
					path:    filepath.Join(n.Path, f.Name),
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
	collect(scan.Root)

	var sizeCandidates []candidateFile
	for _, list := range bySize {
		if len(list) > 1 {
			sizeCandidates = append(sizeCandidates, list...)
		}
	}

	if len(sizeCandidates) == 0 {
		return &DuplicateScanResult{
			RootPath:  scan.Root.Path,
			ElapsedMs: time.Since(start).Milliseconds(),
			Groups:    []DuplicateGroup{},
		}, nil
	}

	workers := runtime.NumCPU() * 2
	if workers < 4 {
		workers = 4
	}
	if workers > 16 {
		workers = 16
	}

	// Stage 2: Partial hash in parallel
	type hashedItem struct {
		file candidateFile
		hash string
	}

	partialCh := make(chan candidateFile, len(sizeCandidates))
	for _, c := range sizeCandidates {
		partialCh <- c
	}
	close(partialCh)

	var partialMu sync.Mutex
	byPartial := make(map[string][]candidateFile)
	var wg sync.WaitGroup

	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for c := range partialCh {
				if ctx.Err() != nil {
					return
				}
				h, err := computePartialHash(c.path, c.size)
				if err != nil {
					continue
				}
				key := h + ":" + string(rune(c.size))
				// Use unambiguous key: hash + size via map key
				_ = key
				partialMu.Lock()
				// Key includes partial hash; size is already guaranteed identical for same-size files,
				// but we combine hash and exact size string safely below.
				byPartial[h] = append(byPartial[h], c)
				partialMu.Unlock()
			}
		}()
	}
	wg.Wait()

	var fullCandidates []candidateFile
	for _, list := range byPartial {
		if len(list) > 1 {
			// Ensure we only pass files that still have >1 match of the same exact size
			subBySize := make(map[int64][]candidateFile)
			for _, item := range list {
				subBySize[item.size] = append(subBySize[item.size], item)
			}
			for _, subList := range subBySize {
				if len(subList) > 1 {
					fullCandidates = append(fullCandidates, subList...)
				}
			}
		}
	}

	if len(fullCandidates) == 0 {
		return &DuplicateScanResult{
			RootPath:  scan.Root.Path,
			ElapsedMs: time.Since(start).Milliseconds(),
			Groups:    []DuplicateGroup{},
		}, nil
	}

	// Stage 3: Full SHA-256 hash in parallel
	fullCh := make(chan candidateFile, len(fullCandidates))
	for _, c := range fullCandidates {
		fullCh <- c
	}
	close(fullCh)

	var fullMu sync.Mutex
	byFull := make(map[string][]candidateFile)

	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for c := range fullCh {
				if ctx.Err() != nil {
					return
				}
				h, err := computeFullHash(c.path)
				if err != nil {
					continue
				}
				fullMu.Lock()
				byFull[h] = append(byFull[h], c)
				fullMu.Unlock()
			}
		}()
	}
	wg.Wait()

	// Build final DuplicateGroup list sorted by wasted space descending
	var groups []DuplicateGroup
	var totalWasted int64
	var totalDupFiles int

	for h, list := range byFull {
		if len(list) < 2 {
			continue
		}
		// Sort oldest first so index 0 is the natural original to keep
		sort.Slice(list, func(i, j int) bool {
			if list[i].modTime == list[j].modTime {
				return len(list[i].path) < len(list[j].path)
			}
			return list[i].modTime < list[j].modTime
		})

		files := make([]DuplicateFile, 0, len(list))
		for _, item := range list {
			files = append(files, DuplicateFile{
				Name:    item.name,
				Path:    item.path,
				Dir:     item.dir,
				ModTime: item.modTime,
			})
		}

		sz := list[0].size
		wasted := sz * int64(len(list)-1)
		totalWasted += wasted
		totalDupFiles += len(list) - 1

		id := h
		if len(id) > 12 {
			id = id[:12]
		}

		cat := classifyFileCategory(list[0].name)
		extLower := strings.ToLower(filepath.Ext(list[0].name))
		isPreviewableImg := sz <= 12*1024*1024 && (extLower == ".png" || extLower == ".jpg" || extLower == ".jpeg" || extLower == ".webp" || extLower == ".gif" || extLower == ".bmp")

		groups = append(groups, DuplicateGroup{
			ID:          id,
			Size:        sz,
			WastedBytes: wasted,
			Count:       len(list),
			Category:    cat,
			IsImage:     isPreviewableImg,
			Files:       files,
		})
	}

	sort.Slice(groups, func(i, j int) bool {
		if groups[i].WastedBytes == groups[j].WastedBytes {
			return groups[i].Size > groups[j].Size
		}
		return groups[i].WastedBytes > groups[j].WastedBytes
	})

	return &DuplicateScanResult{
		RootPath:            scan.Root.Path,
		TotalGroups:         len(groups),
		TotalDuplicateFiles: totalDupFiles,
		TotalWastedBytes:    totalWasted,
		ElapsedMs:           time.Since(start).Milliseconds(),
		Groups:              groups,
	}, nil
}

// GetImagePreviewDataURI returns a base64 data URI for previewing duplicate image files safely.
func GetImagePreviewDataURI(path string) (string, error) {
	st, err := os.Stat(path)
	if err != nil || st.IsDir() || st.Size() <= 0 || st.Size() > 12*1024*1024 {
		return "", os.ErrInvalid
	}
	ext := strings.ToLower(filepath.Ext(path))
	mime := ""
	switch ext {
	case ".png":
		mime = "image/png"
	case ".jpg", ".jpeg":
		mime = "image/jpeg"
	case ".webp":
		mime = "image/webp"
	case ".gif":
		mime = "image/gif"
	case ".bmp":
		mime = "image/bmp"
	default:
		return "", os.ErrInvalid
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(raw), nil
}
