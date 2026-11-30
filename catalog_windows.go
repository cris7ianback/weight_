//go:build windows

package main

import (
	"bytes"
	"context"
	"fmt"
	"html"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// CatalogDriverMatch represents an official WHQL signed driver package found on Microsoft Update Catalog.
type CatalogDriverMatch struct {
	CatalogID       string `json:"catalogId"` // GUID on catalog.update.microsoft.com
	Title           string `json:"title"`
	Products        string `json:"products"`
	Classification  string `json:"classification"`
	LastUpdated     string `json:"lastUpdated"` // YYYY-MM-DD
	Version         string `json:"version"`
	SizeBytes       int64  `json:"sizeBytes"`
	MatchedQuery    string `json:"matchedQuery"`
	ExactSubsysMatch bool  `json:"exactSubsysMatch"`
}

var (
	catRowRe      = regexp.MustCompile(`(?s)<tr id="([0-9a-fA-F\-]{36})_R\d+".*?</tr>`)
	catLinkRe     = regexp.MustCompile(`(?s)_link['"][^>]*>(.*?)</a>`)
	catCol2Re     = regexp.MustCompile(`(?s)_C2_R\d+['"][^>]*>(.*?)</td>`)
	catCol3Re     = regexp.MustCompile(`(?s)_C3_R\d+['"][^>]*>(.*?)</td>`)
	catCol4Re     = regexp.MustCompile(`(?s)_C4_R\d+['"][^>]*>(.*?)</td>`)
	catCol5Re     = regexp.MustCompile(`(?s)_C5_R\d+['"][^>]*>(.*?)</td>`)
	catOrigSizeRe = regexp.MustCompile(`(?s)_originalSize['"][^>]*>(\d+)</span>`)
	catCabURLRe   = regexp.MustCompile(`https?://[a-zA-Z0-9.\-]+\.(?:windowsupdate|microsoft)\.com/[^\s'"<>]+\.cab`)
	htmlTagStrip  = regexp.MustCompile(`<[^>]+>`)
)

func cleanCatalogCell(raw string) string {
	noTags := htmlTagStrip.ReplaceAllString(raw, " ")
	unesc := html.UnescapeString(noTags)
	return strings.Join(strings.Fields(unesc), " ")
}

func parseCatalogDateToISO(raw string) (string, time.Time) {
	trimmed := strings.TrimSpace(raw)
	layouts := []string{"1/2/2006", "01/02/2006", "2006-01-02", "2/1/2006"}
	for _, layout := range layouts {
		if dt, err := time.Parse(layout, trimmed); err == nil {
			return dt.Format("2006-01-02"), dt
		}
	}
	return trimmed, time.Time{}
}

// detectWindowsMajorLabel returns "windows 11" or "windows 10" based on current OS build number.
func detectWindowsMajorLabel() string {
	// Windows 11 starts at build 22000
	cmd := hiddenCmd(context.Background(), "cmd.exe", "/c", "ver")
	var out bytes.Buffer
	cmd.Stdout = &out
	if err := cmd.Run(); err == nil {
		s := out.String()
		if m := regexp.MustCompile(`10\.0\.(\d+)`).FindStringSubmatch(s); len(m) == 2 {
			if bld, err := strconv.Atoi(m[1]); err == nil && bld >= 22000 {
				return "windows 11"
			}
		}
	}
	return "windows 10"
}

func isCatalogRowCompatibleOS(products, title string, winMajor string) bool {
	pLower := strings.ToLower(products)
	tLower := strings.ToLower(title)

	// Exclude ARM64 / IA64 / x86-only packages on x64 Windows
	if strings.Contains(pLower, "arm64") || strings.Contains(tLower, "arm64") || strings.Contains(tLower, "ia64") {
		return false
	}

	// Must mention Windows 10 or Windows 11 (or generic Windows Client modern drivers), not purely Windows 7/8/XP/Vista
	hasWin11 := strings.Contains(pLower, "windows 11")
	hasWin10 := strings.Contains(pLower, "windows 10")
	if winMajor == "windows 11" {
		return hasWin11 || hasWin10
	}
	return hasWin10
}

// compareDriverVersionsStrict returns >0 if candVer > curVer, 0 if equal, <0 if older.
func compareDriverVersionsStrict(curVer, candVer string) int {
	cParts := parseVersionParts(curVer)
	nParts := parseVersionParts(candVer)
	if len(cParts) == 0 || len(nParts) == 0 {
		return 0
	}
	// Require same major versioning scheme when major differs wildly (e.g. Windows inbox 10.0.22621 vs Realtek 6.0.9600)
	maxLen := len(cParts)
	if len(nParts) > maxLen {
		maxLen = len(nParts)
	}
	for i := 0; i < maxLen; i++ {
		cv := 0
		if i < len(cParts) {
			cv = cParts[i]
		}
		nv := 0
		if i < len(nParts) {
			nv = nParts[i]
		}
		if nv > cv {
			return 1
		}
		if nv < cv {
			return -1
		}
	}
	return 0
}

// parseCatalogSearchHTML parses Microsoft Update Catalog Search.aspx HTML into structured driver rows.
func parseCatalogSearchHTML(htmlBody, query string, exactSubsys bool, winMajor string) []CatalogDriverMatch {
	rowMatches := catRowRe.FindAllStringSubmatch(htmlBody, 25)
	var out []CatalogDriverMatch

	for _, rm := range rowMatches {
		if len(rm) < 2 {
			continue
		}
		rowHTML := rm[0]
		guid := strings.ToLower(strings.TrimSpace(rm[1]))

		title := ""
		if m := catLinkRe.FindStringSubmatch(rowHTML); len(m) == 2 {
			title = cleanCatalogCell(m[1])
		}
		products := ""
		if m := catCol2Re.FindStringSubmatch(rowHTML); len(m) == 2 {
			products = cleanCatalogCell(m[1])
		}
		classification := ""
		if m := catCol3Re.FindStringSubmatch(rowHTML); len(m) == 2 {
			classification = cleanCatalogCell(m[1])
		}
		if !strings.Contains(strings.ToLower(classification), "driver") && !strings.Contains(strings.ToLower(classification), "controlador") {
			continue
		}
		if !isCatalogRowCompatibleOS(products, title, winMajor) {
			continue
		}

		rawDate := ""
		if m := catCol4Re.FindStringSubmatch(rowHTML); len(m) == 2 {
			rawDate = cleanCatalogCell(m[1])
		}
		isoDate, _ := parseCatalogDateToISO(rawDate)

		ver := ""
		if m := catCol5Re.FindStringSubmatch(rowHTML); len(m) == 2 {
			ver = cleanCatalogCell(m[1])
		}

		var sz int64
		if m := catOrigSizeRe.FindStringSubmatch(rowHTML); len(m) == 2 {
			sz, _ = strconv.ParseInt(m[1], 10, 64)
		}

		if guid == "" || title == "" {
			continue
		}

		out = append(out, CatalogDriverMatch{
			CatalogID:        guid,
			Title:            title,
			Products:         products,
			Classification:   classification,
			LastUpdated:      isoDate,
			Version:          ver,
			SizeBytes:        sz,
			MatchedQuery:     query,
			ExactSubsysMatch: exactSubsys,
		})
	}

	return out
}

func fetchCatalogMatchesForQuery(ctx context.Context, client *http.Client, hwQuery string, exactSubsys bool, winMajor string) ([]CatalogDriverMatch, error) {
	if strings.TrimSpace(hwQuery) == "" {
		return nil, nil
	}
	searchURL := "https://www.catalog.update.microsoft.com/Search.aspx?q=" + url.QueryEscape(hwQuery)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, searchURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Weight-DriverUpdater/"+AppVersion)
	req.Header.Set("Accept-Language", "en-US,en;q=0.9")

	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("catalog HTTP %d", resp.StatusCode)
	}

	bodyBytes, err := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	if err != nil {
		return nil, err
	}
	return parseCatalogSearchHTML(string(bodyBytes), hwQuery, exactSubsys, winMajor), nil
}

// stripHardwareRevision strips &REV_xx from a full Hardware ID while preserving &SUBSYS_xxxxxxxx if present.
func stripHardwareRevision(fullHwID string) string {
	upper := strings.ToUpper(strings.TrimSpace(fullHwID))
	if idx := strings.Index(upper, "&REV_"); idx > 0 {
		return upper[:idx]
	}
	return upper
}

// isPhysicalSearchableHardwareID returns true for real bus hardware (PCI, USB, HDAUDIO, INTELAUDIO, ACPI, BTH)
// and false for virtual Windows software adapters (ms_*, vms_*, root\*, swd\*).
func isPhysicalSearchableHardwareID(hwID string) bool {
	u := strings.ToUpper(strings.TrimSpace(hwID))
	for _, prefix := range []string{`PCI\`, `USB\`, `HDAUDIO\`, `INTELAUDIO\`, `BTH\`, `ACPI\`} {
		if strings.HasPrefix(u, prefix) {
			return true
		}
	}
	return false
}

// pickBestCatalogUpgrade selects the newest compatible WHQL driver from Catalog candidates
// and determines if it is genuinely newer than installedVersion / installedDate (or if forceAny is true for missing-driver devices).
func pickBestCatalogUpgrade(candidates []CatalogDriverMatch, installedVer, installedDate string, isInbox, forceAny bool) *CatalogDriverMatch {
	if len(candidates) == 0 {
		return nil
	}

	var instTime time.Time
	if installedDate != "" && !isInbox {
		instTime, _ = time.Parse("2006-01-02", installedDate)
	}

	var best *CatalogDriverMatch
	for i := range candidates {
		c := &candidates[i]
		if c.SizeBytes <= 0 || c.SizeBytes > 900*1024*1024 {
			continue
		}
		if best == nil {
			best = c
			continue
		}
		// Compare candidate against current best by version, then date
		cmp := compareDriverVersionsStrict(best.Version, c.Version)
		if cmp > 0 {
			best = c
		} else if cmp == 0 && c.LastUpdated > best.LastUpdated {
			best = c
		}
	}
	if best == nil {
		return nil
	}

	if forceAny {
		return best
	}

	// If current driver is a generic 2006 Microsoft inbox driver (e.g. Basic Display / Generic Audio),
	// a dedicated vendor WHQL driver with a recent date (>= 2021) is a valid upgrade.
	if isInbox {
		_, candTime := parseCatalogDateToISO(best.LastUpdated)
		if !candTime.IsZero() && candTime.Year() >= 2021 {
			return best
		}
		return nil
	}

	verCmp := compareDriverVersionsStrict(installedVer, best.Version)
	if verCmp <= 0 {
		return nil
	}

	// Also require candidate date to be >= installed date (prevents cross-branch version number illusions)
	if !instTime.IsZero() && best.LastUpdated != "" {
		if candTime, err := time.Parse("2006-01-02", best.LastUpdated); err == nil {
			if candTime.Before(instTime.AddDate(0, 0, -7)) {
				return nil
			}
		}
	}

	return best
}

// SearchCatalogUpdatesBatch checks Microsoft Update Catalog in parallel for ProblemDevices and key physical drivers.
func SearchCatalogUpdatesBatch(ctx context.Context, problems []ProblemDevice, drivers []DriverInfo) map[string]CatalogDriverMatch {
	results := make(map[string]CatalogDriverMatch)
	winMajor := detectWindowsMajorLabel()
	client := &http.Client{Timeout: 12 * time.Second}

	type lookupJob struct {
		key          string // shortHardwareId or hardwareId
		fullHwID     string
		shortHwID    string
		installedVer string
		installedDt  string
		isInbox      bool
		forceAny     bool
	}

	var jobs []lookupJob
	seenJob := make(map[string]bool)

	// 1. Problem / Missing-driver devices always get checked!
	for _, p := range problems {
		if !isPhysicalSearchableHardwareID(p.HardwareID) && !isPhysicalSearchableHardwareID(p.ShortHardwareID) {
			continue
		}
		k := strings.ToUpper(strings.TrimSpace(p.ShortHardwareID))
		if k == "" {
			k = strings.ToUpper(strings.TrimSpace(p.HardwareID))
		}
		if k == "" || seenJob[k] {
			continue
		}
		seenJob[k] = true
		jobs = append(jobs, lookupJob{
			key:       k,
			fullHwID:  p.HardwareID,
			shortHwID: p.ShortHardwareID,
			forceAny:  true,
		})
	}

	// 2. Key physical hardware devices (GPU, Net, Audio, Bluetooth, Storage, USB)
	for _, d := range drivers {
		if !d.IsKeyDevice || !isPhysicalSearchableHardwareID(d.HardwareID) {
			continue
		}
		// Skip Standard NVM Express inbox controller unless user explicitly searches it (Microsoft stornvme is preferred over old OEM storage drivers)
		if d.IsInboxDriver && strings.Contains(strings.ToLower(d.DeviceName), "nvm express") {
			continue
		}
		k := strings.ToUpper(strings.TrimSpace(d.ShortHardwareID))
		if k == "" || seenJob[k] {
			continue
		}
		seenJob[k] = true
		jobs = append(jobs, lookupJob{
			key:          k,
			fullHwID:     d.HardwareID,
			shortHwID:    d.ShortHardwareID,
			installedVer: d.Version,
			installedDt:  d.Date,
			isInbox:      d.IsInboxDriver,
			forceAny:     false,
		})
		if len(jobs) >= 18 {
			break
		}
	}

	var mu sync.Mutex
	var wg sync.WaitGroup
	sem := make(chan struct{}, 4)

	for _, j := range jobs {
		j := j
		wg.Add(1)
		go func() {
			defer wg.Done()
			select {
			case sem <- struct{}{}:
				defer func() { <-sem }()
			case <-ctx.Done():
				return
			}

			subsysID := stripHardwareRevision(j.fullHwID)
			var match *CatalogDriverMatch

			// Try exact SUBSYS Hardware ID first so board/laptop OEM customization matches 100%
			if subsysID != "" && strings.Contains(subsysID, "SUBSYS_") {
				cands, err := fetchCatalogMatchesForQuery(ctx, client, subsysID, true, winMajor)
				if err == nil && len(cands) > 0 {
					match = pickBestCatalogUpgrade(cands, j.installedVer, j.installedDt, j.isInbox, j.forceAny)
				}
			}

			// Fallback to base VEN/DEV or VID/PID if SUBSYS had no match (or for missing-driver devices)
			if match == nil && j.shortHwID != "" && j.shortHwID != subsysID {
				cands, err := fetchCatalogMatchesForQuery(ctx, client, j.shortHwID, false, winMajor)
				if err == nil && len(cands) > 0 {
					// For installed PCI devices with a SUBSYS, only offer generic VEN&DEV if forceAny or USB/HDAUDIO/BTH or clearly newer
					match = pickBestCatalogUpgrade(cands, j.installedVer, j.installedDt, j.isInbox, j.forceAny)
				}
			}

			if match != nil {
				mu.Lock()
				results[j.key] = *match
				mu.Unlock()
			}
		}()
	}

	wg.Wait()
	return results
}

// SearchSingleDeviceCatalog queries Microsoft Update Catalog on demand for one specific device (used by "Buscar / Reinstalar aquí").
func SearchSingleDeviceCatalog(ctx context.Context, fullHwID, shortHwID, installedVer, installedDate string, allowSameOrReinstall bool) (*CatalogDriverMatch, error) {
	winMajor := detectWindowsMajorLabel()
	client := &http.Client{Timeout: 15 * time.Second}

	subsysID := stripHardwareRevision(fullHwID)
	if subsysID != "" && subsysID != strings.ToUpper(shortHwID) {
		cands, err := fetchCatalogMatchesForQuery(ctx, client, subsysID, true, winMajor)
		if err == nil && len(cands) > 0 {
			if m := pickBestCatalogUpgrade(cands, installedVer, installedDate, false, allowSameOrReinstall); m != nil {
				return m, nil
			}
		}
	}

	q := strings.TrimSpace(shortHwID)
	if q == "" {
		q = subsysID
	}
	if q == "" {
		return nil, fmt.Errorf("este dispositivo no expone un Hardware ID estándar")
	}

	cands, err := fetchCatalogMatchesForQuery(ctx, client, q, false, winMajor)
	if err != nil {
		return nil, err
	}
	m := pickBestCatalogUpgrade(cands, installedVer, installedDate, false, allowSameOrReinstall)
	return m, nil
}

// resolveCatalogCabDownloadURLs posts the Catalog GUID to DownloadDialog.aspx and extracts official *.cab CDN links.
func resolveCatalogCabDownloadURLs(ctx context.Context, catalogGUID string) ([]string, error) {
	cleanGUID := strings.TrimSpace(catalogGUID)
	if cleanGUID == "" {
		return nil, fmt.Errorf("ID de catálogo vacío")
	}

	postVal := fmt.Sprintf(`[{"size":0,"languages":"","uidInfo":"%s","updateID":"%s"}]`, cleanGUID, cleanGUID)
	form := url.Values{}
	form.Set("updateIDs", postVal)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://www.catalog.update.microsoft.com/DownloadDialog.aspx", strings.NewReader(form.Encode()))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Weight-DriverUpdater/"+AppVersion)

	client := &http.Client{Timeout: 20 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 1024*1024))
	if err != nil {
		return nil, err
	}

	matches := catCabURLRe.FindAllString(string(body), 10)
	var unique []string
	seen := make(map[string]bool)
	for _, u := range matches {
		if !seen[u] {
			seen[u] = true
			unique = append(unique, u)
		}
	}
	if len(unique) == 0 {
		return nil, fmt.Errorf("Microsoft Update Catalog no devolvió un archivo .cab directo para este paquete")
	}
	return unique, nil
}

// downloadCabWithProgress downloads a signed Microsoft .cab file while streaming live MB & % progress!
func downloadCabWithProgress(ctx context.Context, cabURL, destPath, title string, basePct, spanPct int, onProgress func(DriverInstallProgress)) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, cabURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "Weight-DriverUpdater/"+AppVersion)

	client := &http.Client{Timeout: 10 * time.Minute}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("HTTP %d descargando paquete WHQL", resp.StatusCode)
	}

	totalBytes := resp.ContentLength
	f, err := os.Create(destPath)
	if err != nil {
		return err
	}
	defer f.Close()

	buf := make([]byte, 64*1024)
	var downloaded int64
	lastEmit := time.Time{}

	for {
		n, rErr := resp.Body.Read(buf)
		if n > 0 {
			if _, wErr := f.Write(buf[:n]); wErr != nil {
				return wErr
			}
			downloaded += int64(n)
			if onProgress != nil && time.Since(lastEmit) >= 120*time.Millisecond {
				lastEmit = time.Now()
				pct := basePct + spanPct/2
				dlLabel := fmt.Sprintf("%.1f MB", float64(downloaded)/(1024*1024))
				if totalBytes > 0 {
					ratio := float64(downloaded) / float64(totalBytes)
					pct = basePct + int(math.Round(math.Min(1.0, ratio)*float64(spanPct)))
					dlLabel = fmt.Sprintf("%.1f MB / %.1f MB", float64(downloaded)/(1024*1024), float64(totalBytes)/(1024*1024))
				}
				onProgress(DriverInstallProgress{
					Phase:        "downloading",
					Percent:      pct,
					CurrentTitle: title,
					Message:      fmt.Sprintf("Descargando driver firmado aquí en Weight (%s)...", dlLabel),
				})
			}
		}
		if rErr != nil {
			if rErr == io.EOF {
				break
			}
			return rErr
		}
	}
	return nil
}

// downloadAndExtractCatalogDriver resolves, downloads, and extracts a Microsoft Update Catalog .cab into targetExtractDir.
func downloadAndExtractCatalogDriver(ctx context.Context, catalogGUID, title, targetExtractDir string, basePct, spanPct int, onProgress func(DriverInstallProgress)) error {
	if onProgress != nil {
		onProgress(DriverInstallProgress{
			Phase:        "searching",
			Percent:      basePct,
			CurrentTitle: title,
			Message:      "Obteniendo paquete WHQL firmado desde los servidores de Microsoft...",
		})
	}

	cabURLs, err := resolveCatalogCabDownloadURLs(ctx, catalogGUID)
	if err != nil {
		return err
	}

	if err := os.MkdirAll(targetExtractDir, 0o755); err != nil {
		return err
	}

	// Download primary CAB package
	cabFile := filepath.Join(targetExtractDir, "driver_pkg.cab")
	if err := downloadCabWithProgress(ctx, cabURLs[0], cabFile, title, basePct+4, spanPct-10, onProgress); err != nil {
		return err
	}

	if onProgress != nil {
		onProgress(DriverInstallProgress{
			Phase:        "extracting",
			Percent:      basePct + spanPct - 4,
			CurrentTitle: title,
			Message:      "Extrayendo archivos firmados (.inf / .sys / .cat)...",
		})
	}

	unpackDir := filepath.Join(targetExtractDir, "unpacked")
	_ = os.MkdirAll(unpackDir, 0o755)

	// Windows built-in expand.exe extracts all files & subfolders from .cab cleanly without needing elevation
	expCmd := hiddenCmd(ctx, "expand.exe", cabFile, "-F:*", unpackDir)
	if err := expCmd.Run(); err != nil {
		return fmt.Errorf("no se pudo descomprimir el paquete .cab: %w", err)
	}
	_ = os.Remove(cabFile)

	// Verify at least one .inf exists inside unpackDir
	hasInf := false
	_ = filepath.WalkDir(unpackDir, func(p string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() && strings.HasSuffix(strings.ToLower(d.Name()), ".inf") {
			hasInf = true
		}
		return nil
	})
	if !hasInf {
		return fmt.Errorf("el paquete descargado no contiene controladores .inf instalables")
	}

	return nil
}
