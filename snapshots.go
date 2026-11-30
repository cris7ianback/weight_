package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// DiskSnapshot stores a lightweight size fingerprint of a scanned root and its top folders.
type DiskSnapshot struct {
	RootPath    string           `json:"rootPath"`
	Timestamp   int64            `json:"timestamp"`
	TotalSize   int64            `json:"totalSize"`
	FolderSizes map[string]int64 `json:"folderSizes"`
}

type snapshotStoreFile struct {
	Snapshots map[string]DiskSnapshot `json:"snapshots"`
}

var snapshotMu sync.Mutex

func getSnapshotFilePath() string {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		home, _ := os.UserHomeDir()
		if home != "" {
			base = filepath.Join(home, "AppData", "Local")
		} else {
			base = os.TempDir()
		}
	}
	return filepath.Join(base, "Weight", "snapshots.json")
}

func loadAllSnapshots() map[string]DiskSnapshot {
	p := getSnapshotFilePath()
	raw, err := os.ReadFile(p)
	if err != nil {
		return make(map[string]DiskSnapshot)
	}
	var sf snapshotStoreFile
	if err := json.Unmarshal(raw, &sf); err != nil || sf.Snapshots == nil {
		return make(map[string]DiskSnapshot)
	}
	return sf.Snapshots
}

// GetSavedSnapshotsSummary returns the latest saved snapshot metadata for each scanned drive/folder.
func GetSavedSnapshotsSummary() map[string]DiskSnapshot {
	snapshotMu.Lock()
	defer snapshotMu.Unlock()
	all := loadAllSnapshots()
	// Return shallow summaries without huge folder maps for fast Home dashboard display
	out := make(map[string]DiskSnapshot, len(all))
	for k, v := range all {
		out[k] = DiskSnapshot{
			RootPath:  v.RootPath,
			Timestamp: v.Timestamp,
			TotalSize: v.TotalSize,
		}
	}
	return out
}

// RecordAndCompareSnapshot loads any prior snapshot for scan.Root, saves the new snapshot (depth <= 2),
// and returns the previous snapshot so growth deltas can be displayed.
func RecordAndCompareSnapshot(scan *ScanResult) *DiskSnapshot {
	if scan == nil || scan.Root == nil || scan.Cancelled {
		return nil
	}

	snapshotMu.Lock()
	defer snapshotMu.Unlock()

	all := loadAllSnapshots()
	normRoot := normalizePath(scan.Root.Path)
	var prev *DiskSnapshot
	if old, ok := all[normRoot]; ok {
		oldCopy := old
		prev = &oldCopy
	}

	folderSizes := make(map[string]int64)
	folderSizes[normRoot] = scan.Root.TotalSize
	for _, d1 := range scan.Root.Subdirs {
		folderSizes[normalizePath(d1.Path)] = d1.TotalSize
		for _, d2 := range d1.Subdirs {
			folderSizes[normalizePath(d2.Path)] = d2.TotalSize
		}
	}

	all[normRoot] = DiskSnapshot{
		RootPath:    scan.Root.Path,
		Timestamp:   time.Now().Unix(),
		TotalSize:   scan.Root.TotalSize,
		FolderSizes: folderSizes,
	}

	dest := getSnapshotFilePath()
	_ = os.MkdirAll(filepath.Dir(dest), 0o755)
	if raw, err := json.Marshal(snapshotStoreFile{Snapshots: all}); err == nil {
		_ = os.WriteFile(dest, raw, 0o644)
	}

	return prev
}
