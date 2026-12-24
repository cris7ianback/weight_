package main

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

func TestScanDirectoryAndBuildFolderView(t *testing.T) {
	tmp := t.TempDir()

	// Create structure:
	// tmp/
	//   big/
	//     nested/
	//       large.bin (5000 bytes)
	//     medium.bin  (2000 bytes)
	//   small/
	//     tiny.bin    (500 bytes)
	//   root.bin      (1000 bytes)
	mustWrite := func(rel string, size int) {
		t.Helper()
		full := filepath.Join(tmp, rel)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatalf("mkdir %s: %v", full, err)
		}
		if err := os.WriteFile(full, make([]byte, size), 0o644); err != nil {
			t.Fatalf("write %s: %v", full, err)
		}
	}

	mustWrite(filepath.Join("big", "nested", "large.bin"), 5000)
	mustWrite(filepath.Join("big", "medium.bin"), 2000)
	mustWrite(filepath.Join("small", "tiny.bin"), 500)
	mustWrite("root.bin", 1000)

	res, err := ScanDirectory(context.Background(), tmp, nil)
	if err != nil {
		t.Fatalf("ScanDirectory failed: %v", err)
	}

	if res.Root.TotalSize != 8500 {
		t.Fatalf("expected root total 8500, got %d", res.Root.TotalSize)
	}
	if res.Root.FileCount != 4 {
		t.Fatalf("expected 4 files, got %d", res.Root.FileCount)
	}

	rootView := res.BuildFolderView(tmp)
	if len(rootView.Items) != 3 {
		t.Fatalf("expected 3 top-level items, got %d", len(rootView.Items))
	}
	// Sorted descending: big (7000), root.bin (1000), small (500)
	if rootView.Items[0].Name != "big" || rootView.Items[0].Size != 7000 || !rootView.Items[0].IsDir {
		t.Fatalf("unexpected first item: %+v", rootView.Items[0])
	}
	if rootView.Items[1].Name != "root.bin" || rootView.Items[1].Size != 1000 || rootView.Items[1].IsDir {
		t.Fatalf("unexpected second item: %+v", rootView.Items[1])
	}
	if rootView.Items[2].Name != "small" || rootView.Items[2].Size != 500 || !rootView.Items[2].IsDir {
		t.Fatalf("unexpected third item: %+v", rootView.Items[2])
	}

	// Drill down into big/nested
	nestedPath := filepath.Join(tmp, "big", "nested")
	nestedView := res.BuildFolderView(nestedPath)
	if nestedView.TotalSize != 5000 {
		t.Fatalf("expected nested total 5000, got %d", nestedView.TotalSize)
	}
	if len(nestedView.Breadcrumbs) != 3 {
		t.Fatalf("expected 3 breadcrumbs, got %d", len(nestedView.Breadcrumbs))
	}
	if nestedView.ParentPath != filepath.Join(tmp, "big") {
		t.Fatalf("unexpected parent path: %s", nestedView.ParentPath)
	}
}

func TestMeasureAndCleanDirectoryContents(t *testing.T) {
	tmp := t.TempDir()
	sub := filepath.Join(tmp, "cache_sub")
	if err := os.MkdirAll(sub, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(tmp, "a.tmp"), make([]byte, 1200), 0o644); err != nil {
		t.Fatalf("write a: %v", err)
	}
	if err := os.WriteFile(filepath.Join(sub, "b.tmp"), make([]byte, 800), 0o644); err != nil {
		t.Fatalf("write b: %v", err)
	}

	sz, cnt := measureDirStats(context.Background(), tmp)
	if sz != 2000 || cnt != 2 {
		t.Fatalf("expected 2000 bytes & 2 files, got %d & %d", sz, cnt)
	}

	freed, del, skip := cleanDirectoryContents(tmp)
	if freed != 2000 || del < 2 || skip != 0 {
		t.Fatalf("unexpected clean result: freed=%d del=%d skip=%d", freed, del, skip)
	}

	// Root directory itself must still exist and be empty
	entries, err := os.ReadDir(tmp)
	if err != nil {
		t.Fatalf("expected root dir to remain: %v", err)
	}
	if len(entries) != 0 {
		t.Fatalf("expected empty dir after clean, got %d entries", len(entries))
	}
}

func TestFindDuplicatesInResult(t *testing.T) {
	tmp := t.TempDir()

	dupContent := make([]byte, 20000)
	for i := range dupContent {
		dupContent[i] = byte(i % 251)
	}
	diffSameSize := make([]byte, 20000)
	copy(diffSameSize, dupContent)
	diffSameSize[10000] ^= 0xFF // Differs only in the middle (tests stage 3 full hash!)

	uniqueContent := make([]byte, 15000)
	for i := range uniqueContent {
		uniqueContent[i] = byte((i * 7) % 251)
	}

	write := func(rel string, data []byte) {
		t.Helper()
		full := filepath.Join(tmp, rel)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
		if err := os.WriteFile(full, data, 0o644); err != nil {
			t.Fatalf("write: %v", err)
		}
	}

	write(filepath.Join("a", "photo.jpg"), dupContent)
	write(filepath.Join("b", "photo_copy.jpg"), dupContent)
	write(filepath.Join("c", "same_size_different_mid.jpg"), diffSameSize)
	write(filepath.Join("d", "unique.bin"), uniqueContent)

	scanRes, err := ScanDirectory(context.Background(), tmp, nil)
	if err != nil {
		t.Fatalf("ScanDirectory failed: %v", err)
	}

	dupRes, err := FindDuplicatesInResult(context.Background(), scanRes, 1024)
	if err != nil {
		t.Fatalf("FindDuplicatesInResult failed: %v", err)
	}

	if dupRes.TotalGroups != 1 {
		t.Fatalf("expected 1 duplicate group, got %d", dupRes.TotalGroups)
	}
	if dupRes.TotalDuplicateFiles != 1 {
		t.Fatalf("expected 1 redundant copy, got %d", dupRes.TotalDuplicateFiles)
	}
	if dupRes.TotalWastedBytes != 20000 {
		t.Fatalf("expected 20000 wasted bytes, got %d", dupRes.TotalWastedBytes)
	}
	if len(dupRes.Groups[0].Files) != 2 {
		t.Fatalf("expected 2 files in group, got %d", len(dupRes.Groups[0].Files))
	}
}

func TestParseWingetUpgradeOutput(t *testing.T) {
	sample := "\r  - \rNombre                         Id                        Versión       Disponible    Origen\r\n" +
		"-------------------------------------------------------------------------------------------\r\n" +
		"Google Chrome                  Google.Chrome             122.0.6261    131.0.6778    winget\r\n" +
		"Visual Studio Code             Microsoft.VSCode          1.95.1        1.96.2        winget\r\n" +
		"Git                            Git.Git                   2.40.0        2.47.1        winget\r\n" +
		"3 actualizaciones disponibles.\r\n"

	items := parseWingetUpgradeOutput(sample)
	if len(items) != 3 {
		t.Fatalf("expected 3 items, got %d", len(items))
	}

	// Obsolete items should be sorted first (Git: minor +7, Chrome: major +9)
	if items[0].Status != "obsolete" || items[1].Status != "obsolete" {
		t.Fatalf("expected first 2 items to be obsolete, got %+v and %+v", items[0], items[1])
	}
	if items[2].ID != "Microsoft.VSCode" || items[2].Status != "outdated" {
		t.Fatalf("expected VSCode to be outdated, got %+v", items[2])
	}
}

func TestNormalizeUninstallCommand(t *testing.T) {
	got := normalizeUninstallCommand("MsiExec.exe /I{12345678-ABCD-1234-ABCD-1234567890AB}")
	want := "MsiExec.exe /X{12345678-ABCD-1234-ABCD-1234567890AB}"
	if got != want {
		t.Fatalf("expected %q, got %q", want, got)
	}
	silentMSI := buildSilentUninstallCommand("", "MsiExec.exe /I{12345678-ABCD-1234-ABCD-1234567890AB}")
	if silentMSI != "MsiExec.exe /X{12345678-ABCD-1234-ABCD-1234567890AB} /qn /norestart" {
		t.Fatalf("unexpected silent MSI: %q", silentMSI)
	}
	silentInno := buildSilentUninstallCommand("", `"C:\Program Files\App\unins000.exe"`)
	if silentInno != `"C:\Program Files\App\unins000.exe" /VERYSILENT /SUPPRESSMSGBOXES /NORESTART` {
		t.Fatalf("unexpected silent Inno: %q", silentInno)
	}
	if formatInstallDate("20261129") != "2026-11-29" {
		t.Fatalf("unexpected formatted date: %s", formatInstallDate("20261129"))
	}
}

func TestSearchGlobal(t *testing.T) {
	tmp := t.TempDir()
	mustWrite := func(rel string, size int) {
		t.Helper()
		full := filepath.Join(tmp, rel)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
		if err := os.WriteFile(full, make([]byte, size), 0o644); err != nil {
			t.Fatalf("write: %v", err)
		}
	}
	mustWrite(filepath.Join("media", "clip.mp4"), 4000)
	mustWrite(filepath.Join("docs", "report.pdf"), 1500)

	res, err := ScanDirectory(context.Background(), tmp, nil)
	if err != nil {
		t.Fatalf("scan: %v", err)
	}

	found := res.SearchGlobal("*.mp4", 10)
	if len(found) != 1 || found[0].Name != "clip.mp4" {
		t.Fatalf("unexpected global search result: %+v", found)
	}
}


func TestRemovePathsAndCategoryBreakdown(t *testing.T) {
	tmp := t.TempDir()
	mustWrite := func(rel string, size int) string {
		t.Helper()
		full := filepath.Join(tmp, rel)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatalf("mkdir %s: %v", full, err)
		}
		if err := os.WriteFile(full, make([]byte, size), 0o644); err != nil {
			t.Fatalf("write %s: %v", full, err)
		}
		return full
	}

	vidPath := mustWrite(filepath.Join("media", "clip.mp4"), 6000)
	mustWrite(filepath.Join("code", "main.go"), 2000)
	subRemove := filepath.Join(tmp, "old_folder")
	mustWrite(filepath.Join("old_folder", "archive.zip"), 4000)

	res, err := ScanDirectory(context.Background(), tmp, nil)
	if err != nil {
		t.Fatalf("ScanDirectory failed: %v", err)
	}
	if res.Root.TotalSize != 12000 {
		t.Fatalf("expected 12000 bytes, got %d", res.Root.TotalSize)
	}

	cats := res.GetCategoryBreakdown(tmp)
	if len(cats) != 3 || cats[0].ID != "videos" || cats[0].Size != 6000 {
		t.Fatalf("unexpected category breakdown: %+v", cats)
	}

	// Remove one file and one entire folder in memory
	res.RemovePaths([]string{vidPath, subRemove})
	if res.Root.TotalSize != 2000 || res.Root.FileCount != 1 {
		t.Fatalf("expected remaining 2000 bytes & 1 file after RemovePaths, got %d bytes & %d files", res.Root.TotalSize, res.Root.FileCount)
	}
}

func TestSemanticVersionAndDiagnostics(t *testing.T) {
	if !isNewerSemanticVersion("1.2.0", "v1.2.1") {
		t.Fatal("expected v1.2.1 > 1.2.0")
	}
	if !isNewerSemanticVersion("1.2.0", "v2.0.0") {
		t.Fatal("expected v2.0.0 > 1.2.0")
	}
	if isNewerSemanticVersion("1.2.0", "v1.2.0") {
		t.Fatal("expected v1.2.0 == 1.2.0 (not newer)")
	}
	if isNewerSemanticVersion("1.2.0", "v1.1.9") {
		t.Fatal("expected v1.1.9 < 1.2.0")
	}

	diag, err := CheckSystemDependencies(context.Background())
	if err != nil || diag == nil || len(diag.Items) < 4 {
		t.Fatalf("unexpected diagnostics result: %+v, err=%v", diag, err)
	}
}

func TestScanDevProjectsAndPorts(t *testing.T) {
	tmp := t.TempDir()
	projDir := filepath.Join(tmp, "my-web-app")
	nmDir := filepath.Join(projDir, "node_modules", "pkg")
	if err := os.MkdirAll(nmDir, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(projDir, "package.json"), []byte(`{"name":"demo"}`), 0o644); err != nil {
		t.Fatalf("write pkg.json: %v", err)
	}
	// Write 3 MB inside node_modules so it exceeds the 2 MB threshold
	if err := os.WriteFile(filepath.Join(nmDir, "bundle.js"), make([]byte, 3*1024*1024), 0o644); err != nil {
		t.Fatalf("write bundle: %v", err)
	}

	devRes, err := ScanDevProjects(context.Background(), tmp)
	if err != nil {
		t.Fatalf("ScanDevProjects failed: %v", err)
	}
	if devRes.TotalItems != 1 || devRes.Items[0].ProjectName != "my-web-app" {
		t.Fatalf("unexpected dev scan result: %+v", devRes)
	}

	portsRes, err := GetListeningPorts(context.Background())
	if err != nil || portsRes == nil {
		t.Fatalf("GetListeningPorts failed: %v", err)
	}
}


func TestDriverHardwareIDAndPnPHelpers(t *testing.T) {
	short := extractShortHardwareID(`PCI\VEN_10DE&DEV_2504&SUBSYS_88161043&REV_A1`)
	if short != `PCI\VEN_10DE&DEV_2504` {
		t.Fatalf("expected PCI\\VEN_10DE&DEV_2504, got %s", short)
	}
	usbShort := extractShortHardwareID(`USB\VID_8087&PID_0026&REV_0002`)
	if usbShort != `USB\VID_8087&PID_0026` {
		t.Fatalf("expected USB\\VID_8087&PID_0026, got %s", usbShort)
	}
	if decodeHardwareVendorByID(short) != "NVIDIA" {
		t.Fatalf("expected NVIDIA vendor decode, got %s", decodeHardwareVendorByID(short))
	}
	if decodeHardwareVendorByID(usbShort) != "Intel" {
		t.Fatalf("expected Intel vendor decode, got %s", decodeHardwareVendorByID(usbShort))
	}
	errTitle, _ := describePnPErrorCode(28)
	if errTitle == "" {
		t.Fatal("expected non-empty error title for Code 28")
	}
	catURL := buildMicrosoftCatalogURL(short, "GeForce RTX")
	if catURL == "" {
		t.Fatal("expected valid Microsoft Update Catalog URL")
	}
}


func TestParseWingetProgressLine(t *testing.T) {
	ph, pct, dl, ok := parseWingetProgressLine("  ██████████░░░░░░░░░░  14.2 MB / 28.4 MB")
	if !ok || ph != "downloading" || dl != "14.2 MB / 28.4 MB" || pct < 35 || pct > 45 {
		t.Fatalf("unexpected download progress parse: ok=%v ph=%s pct=%d dl=%s", ok, ph, pct, dl)
	}

	ph2, pct2, _, ok2 := parseWingetProgressLine("Iniciando instalación de paquete...")
	if !ok2 || ph2 != "installing" || pct2 != 84 {
		t.Fatalf("unexpected Spanish install phase parse: ok=%v ph=%s pct=%d", ok2, ph2, pct2)
	}

	ph3, pct3, _, ok3 := parseWingetProgressLine("Successfully installed")
	if !ok3 || ph3 != "done" || pct3 != 100 {
		t.Fatalf("unexpected done phase parse: ok=%v ph=%s pct=%d", ok3, ph3, pct3)
	}
}
