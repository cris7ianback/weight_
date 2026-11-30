//go:build windows

package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// SoftwareUpdate represents an installed program that has a newer version available via winget.
type SoftwareUpdate struct {
	Name         string `json:"name"`
	ID           string `json:"id"`
	CurrentVer   string `json:"currentVer"`
	AvailableVer string `json:"availableVer"`
	Source       string `json:"source"`
	Status       string `json:"status"` // "obsolete" | "outdated"
	StatusLabel  string `json:"statusLabel"`
}

// SoftwareScanResult holds the result of checking installed software via winget.
type SoftwareScanResult struct {
	WingetAvailable   bool             `json:"wingetAvailable"`
	TotalOutdated     int              `json:"totalOutdated"`
	VeryObsoleteCount int              `json:"veryObsoleteCount"`
	ElapsedMs         int64            `json:"elapsedMs"`
	Error             string           `json:"error"`
	Items             []SoftwareUpdate `json:"items"`
}

// SoftwarePackageTarget identifies one package in an in-app silent upgrade queue.
type SoftwarePackageTarget struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// SoftwareUpgradeProgress is streamed via Wails events ("software:upgrade-progress") while apps update in-app.
type SoftwareUpgradeProgress struct {
	ID             string `json:"id"`
	Name           string `json:"name"`
	Phase          string `json:"phase"` // "queued" | "preparing" | "downloading" | "verifying" | "installing" | "elevating" | "done" | "error"
	Percent        int    `json:"percent"`
	DownloadedText string `json:"downloadedText"` // e.g. "18.4 MB / 42.1 MB"
	Message        string `json:"message"`
	QueueIndex     int    `json:"queueIndex"` // 1-based
	QueueTotal     int    `json:"queueTotal"`
	Done           bool   `json:"done"`
	Success        bool   `json:"success"`
}

// SoftwareBatchResult summarizes a multi-app in-app silent upgrade session.
type SoftwareBatchResult struct {
	TotalRequested int      `json:"totalRequested"`
	SucceededCount int      `json:"succeededCount"`
	FailedCount    int      `json:"failedCount"`
	Cancelled      bool     `json:"cancelled"`
	SucceededIDs   []string `json:"succeededIds"`
	Message        string   `json:"message"`
}

// UpgradeResult reports the outcome of upgrading software, drivers, or system tools.
type UpgradeResult struct {
	Success bool   `json:"success"`
	Message string `json:"message"`
}

func hiddenCmd(ctx context.Context, name string, args ...string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	return cmd
}

var (
	numPartRe      = regexp.MustCompile(`\d+`)
	dlBytesProgRe  = regexp.MustCompile(`(?i)(\d+(?:[.,]\d+)?)\s*(KB|MB|GB)\s*/\s*(\d+(?:[.,]\d+)?)\s*(KB|MB|GB)`)
	dlPercentRe    = regexp.MustCompile(`(\d{1,3})\s*%`)
)

func parseVersionParts(v string) []int {
	matches := numPartRe.FindAllString(v, 4)
	parts := make([]int, 0, len(matches))
	for _, m := range matches {
		if n, err := strconv.Atoi(m); err == nil {
			parts = append(parts, n)
		}
	}
	return parts
}

func unitMultiplier(unit string) float64 {
	switch strings.ToUpper(strings.TrimSpace(unit)) {
	case "KB":
		return 1024
	case "MB":
		return 1024 * 1024
	case "GB":
		return 1024 * 1024 * 1024
	default:
		return 1
	}
}

// parseWingetProgressLine inspects a single line/carriage-return segment from winget stdout
// and extracts phase, percent (0..100), and human download progress ("14.2 MB / 35.0 MB") across English & Spanish locales.
func parseWingetProgressLine(rawLine string) (phase string, pct int, dlText string, matched bool) {
	line := strings.TrimSpace(rawLine)
	if len(line) < 3 {
		return "", 0, "", false
	}

	// Check byte counter e.g. "14.2 MB / 56.0 MB"
	if m := dlBytesProgRe.FindStringSubmatch(line); len(m) == 5 {
		curVal, err1 := strconv.ParseFloat(strings.ReplaceAll(m[1], ",", "."), 64)
		totVal, err2 := strconv.ParseFloat(strings.ReplaceAll(m[3], ",", "."), 64)
		dlStr := fmt.Sprintf("%s %s / %s %s", m[1], strings.ToUpper(m[2]), m[3], strings.ToUpper(m[4]))
		if err1 == nil && err2 == nil && totVal > 0 {
			curBytes := curVal * unitMultiplier(m[2])
			totBytes := totVal * unitMultiplier(m[4])
			if totBytes > 0 {
				ratio := (curBytes / totBytes) * 100.0
				// Map download phase into 12%..68% of total upgrade bar
				mapped := 12 + int(math.Round(math.Min(100, math.Max(0, ratio))*0.56))
				return "downloading", mapped, dlStr, true
			}
		}
		return "downloading", 35, dlStr, true
	}

	lower := strings.ToLower(line)

	if strings.Contains(lower, "downloading") || strings.Contains(lower, "descargando") {
		return "downloading", 14, "", true
	}
	if strings.Contains(lower, "verified") || strings.Contains(lower, "verific") || strings.Contains(lower, "hash") {
		return "verifying", 72, "", true
	}
	if strings.Contains(lower, "starting package install") || strings.Contains(lower, "iniciando instalaci") || strings.Contains(lower, "instalando") || strings.Contains(lower, "installing") {
		return "installing", 84, "", true
	}
	if strings.Contains(lower, "successfully installed") || strings.Contains(lower, "instalado correctamente") {
		return "done", 100, "", true
	}

	if m := dlPercentRe.FindStringSubmatch(line); len(m) == 2 {
		if v, err := strconv.Atoi(m[1]); err == nil && v >= 0 && v <= 100 {
			mapped := 12 + int(math.Round(float64(v)*0.56))
			return "downloading", mapped, fmt.Sprintf("%d%%", v), true
		}
	}

	return "", 0, "", false
}

// classifySoftwareObsolescence determines if a version gap indicates very outdated software.
func classifySoftwareObsolescence(currentVer, availVer string) (string, string) {
	cur := parseVersionParts(currentVer)
	avail := parseVersionParts(availVer)

	if len(cur) == 0 || len(avail) == 0 {
		return "outdated", "Actualizable"
	}

	if avail[0] > cur[0] {
		return "obsolete", "Muy obsoleto"
	}
	if len(cur) >= 2 && len(avail) >= 2 && avail[0] == cur[0] && (avail[1]-cur[1]) >= 5 {
		return "obsolete", "Muy obsoleto"
	}

	return "outdated", "Actualizable"
}

// parseWingetUpgradeOutput parses `winget upgrade` tabular output cleanly across locales.
func parseWingetUpgradeOutput(raw string) []SoftwareUpdate {
	lines := strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n")

	sepIdx := -1
	for i, line := range lines {
		if idx := strings.LastIndex(line, "\r"); idx >= 0 {
			line = line[idx+1:]
		}
		trimmed := strings.TrimSpace(line)
		if len(trimmed) >= 20 && strings.Trim(trimmed, "-") == "" {
			sepIdx = i
			break
		}
	}

	if sepIdx <= 0 {
		return nil
	}

	var items []SoftwareUpdate
	multiSpace := regexp.MustCompile(`\s{2,}`)

	for i := sepIdx + 1; i < len(lines); i++ {
		line := lines[i]
		if idx := strings.LastIndex(line, "\r"); idx >= 0 {
			line = line[idx+1:]
		}
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		if !strings.Contains(trimmed, "  ") {
			break
		}

		cols := multiSpace.Split(trimmed, -1)
		if len(cols) < 4 {
			continue
		}

		name := strings.TrimSpace(cols[0])
		id := strings.TrimSpace(cols[1])
		curVer := strings.TrimSpace(cols[2])
		availVer := strings.TrimSpace(cols[3])
		source := "winget"
		if len(cols) >= 5 {
			source = strings.TrimSpace(cols[4])
		}

		if id == "" || availVer == "" {
			continue
		}

		cleanCur := strings.TrimPrefix(curVer, "< ")
		status, label := classifySoftwareObsolescence(cleanCur, availVer)

		items = append(items, SoftwareUpdate{
			Name:         name,
			ID:           id,
			CurrentVer:   curVer,
			AvailableVer: availVer,
			Source:       source,
			Status:       status,
			StatusLabel:  label,
		})
	}

	sort.Slice(items, func(i, j int) bool {
		if items[i].Status != items[j].Status {
			return items[i].Status == "obsolete"
		}
		return strings.ToLower(items[i].Name) < strings.ToLower(items[j].Name)
	})

	return items
}

// CheckSoftwareUpdates queries winget for upgradable software.
func CheckSoftwareUpdates(ctx context.Context) (*SoftwareScanResult, error) {
	start := time.Now()

	wgPath := resolveWingetPath()
	if wgPath == "" {
		return &SoftwareScanResult{
			WingetAvailable: false,
			ElapsedMs:       time.Since(start).Milliseconds(),
			Error:           "Falta instalar winget (Windows Package Manager) en este equipo.",
			Items:           []SoftwareUpdate{},
		}, nil
	}

	runCtx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()

	cmd := hiddenCmd(runCtx, wgPath, "upgrade", "--accept-source-agreements", "--disable-interactivity")
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &out
	_ = cmd.Run()

	items := parseWingetUpgradeOutput(out.String())
	veryObs := 0
	for _, it := range items {
		if it.Status == "obsolete" {
			veryObs++
		}
	}

	return &SoftwareScanResult{
		WingetAvailable:   true,
		TotalOutdated:     len(items),
		VeryObsoleteCount: veryObs,
		ElapsedMs:         time.Since(start).Milliseconds(),
		Items:             items,
	}, nil
}

func phaseLabelSpanish(phase, dlText string) string {
	switch phase {
	case "preparing":
		return "Preparando actualización silenciosa..."
	case "downloading":
		if dlText != "" {
			return "Descargando dentro de Weight (" + dlText + ")..."
		}
		return "Descargando instalador oficial..."
	case "verifying":
		return "Verificando integridad SHA-256..."
	case "installing":
		return "Instalando silenciosamente en segundo plano..."
	case "elevating":
		return "Completando instalación silenciosa como Administrador..."
	case "done":
		return "Actualizado correctamente"
	default:
		return "Procesando..."
	}
}

func needsElevationFallback(output string) bool {
	lower := strings.ToLower(output)
	return strings.Contains(lower, "administrator") ||
		strings.Contains(lower, "administrador") ||
		strings.Contains(lower, "elevation") ||
		strings.Contains(lower, "elevación") ||
		strings.Contains(lower, "access is denied") ||
		strings.Contains(lower, "acceso denegado") ||
		strings.Contains(lower, "1603")
}

func isAlreadyUpToDateWinget(output string) bool {
	lower := strings.ToLower(output)
	return strings.Contains(lower, "no available upgrade") ||
		strings.Contains(lower, "no newer package versions") ||
		strings.Contains(lower, "no se encontraron actualizaciones") ||
		strings.Contains(lower, "already installed") ||
		strings.Contains(lower, "ya está instalado")
}

// runSilentWingetSingle executes `winget <subcmd> --id <id> --silent` completely hidden inside Weight,
// streaming live download/install progress via onProgress and automatically elevating if a machine-wide installer needs UAC.
func runSilentWingetSingle(
	ctx context.Context,
	subcmd string, // "upgrade" or "install"
	pkg SoftwarePackageTarget,
	qIndex, qTotal int,
	onProgress func(SoftwareUpgradeProgress),
) *UpgradeResult {
	wgPath := resolveWingetPath()
	if wgPath == "" {
		return &UpgradeResult{Success: false, Message: "winget no está instalado."}
	}

	emit := func(phase string, pct int, dlText, msg string, done, ok bool) {
		if onProgress == nil {
			return
		}
		if msg == "" {
			msg = phaseLabelSpanish(phase, dlText)
		}
		onProgress(SoftwareUpgradeProgress{
			ID:             pkg.ID,
			Name:           pkg.Name,
			Phase:          phase,
			Percent:        pct,
			DownloadedText: dlText,
			Message:        msg,
			QueueIndex:     qIndex,
			QueueTotal:     qTotal,
			Done:           done,
			Success:        ok,
		})
	}

	emit("preparing", 8, "", "Preparando actualización silenciosa...", false, false)

	runCtx, cancel := context.WithTimeout(ctx, 8*time.Minute)
	defer cancel()

	args := []string{
		subcmd,
		"--id", pkg.ID,
		"--exact",
		"--silent",
		"--accept-package-agreements",
		"--accept-source-agreements",
		"--disable-interactivity",
	}
	if subcmd == "upgrade" {
		args = append(args, "--include-unknown")
	}

	cmd := hiddenCmd(runCtx, wgPath, args...)
	stdoutPipe, err := cmd.StdoutPipe()
	if err != nil {
		return &UpgradeResult{Success: false, Message: err.Error()}
	}
	cmd.Stderr = cmd.Stdout

	if err := cmd.Start(); err != nil {
		return &UpgradeResult{Success: false, Message: err.Error()}
	}

	var fullLog bytes.Buffer
	var lineBuf bytes.Buffer
	curPct := 8
	curPhase := "preparing"
	curDL := ""
	lastEmit := time.Time{}

	readBuf := make([]byte, 512)
	for {
		n, rErr := stdoutPipe.Read(readBuf)
		if n > 0 {
			chunk := readBuf[:n]
			fullLog.Write(chunk)
			for _, b := range chunk {
				if b == '\r' || b == '\n' {
					seg := lineBuf.String()
					lineBuf.Reset()
					if ph, p, dl, ok := parseWingetProgressLine(seg); ok {
						if p > curPct {
							curPct = p
						}
						curPhase = ph
						if dl != "" {
							curDL = dl
						}
						if time.Since(lastEmit) >= 120*time.Millisecond || ph == "installing" || ph == "verifying" || ph == "done" {
							lastEmit = time.Now()
							emit(curPhase, curPct, curDL, "", false, false)
						}
					}
				} else {
					lineBuf.WriteByte(b)
				}
			}
		}
		if rErr != nil {
			if rErr != io.EOF {
				_ = rErr
			}
			break
		}
	}

	waitErr := cmd.Wait()
	outStr := fullLog.String()

	if ctx.Err() != nil {
		emit("error", curPct, "", "Actualización detenida por el usuario.", true, false)
		return &UpgradeResult{Success: false, Message: "Cancelado por el usuario."}
	}

	if waitErr == nil || isAlreadyUpToDateWinget(outStr) {
		emit("done", 100, "", "Actualizado correctamente en segundo plano.", true, true)
		return &UpgradeResult{Success: true, Message: "Actualizado correctamente."}
	}

	// Automatic silent UAC elevation fallback if package in Program Files required Administrator rights
	if !isProcessElevated() && needsElevationFallback(outStr) {
		emit("elevating", 82, "", "Requiere permiso de Administrador (UAC) para actualizar en Program Files...", false, false)
		quotedArgs := make([]string, 0, len(args))
		for _, a := range args {
			quotedArgs = append(quotedArgs, "'"+strings.ReplaceAll(a, "'", "''")+"'")
		}
		tmpScript := filepath.Join(os.TempDir(), fmt.Sprintf("weight_wg_elev_%d.ps1", time.Now().UnixNano()))
		psBody := fmt.Sprintf(`$p = Start-Process -FilePath '%s' -Verb RunAs -WindowStyle Hidden -PassThru -Wait -ArgumentList %s; exit $p.ExitCode`,
			strings.ReplaceAll(wgPath, "'", "''"),
			strings.Join(quotedArgs, ","),
		)
		_ = writeUTF8BOMFile(tmpScript, psBody)
		elevCmd := hiddenCmd(runCtx, "powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", tmpScript)
		elevErr := elevCmd.Run()
		_ = os.Remove(tmpScript)
		if elevErr == nil {
			emit("done", 100, "", "Actualizado correctamente como Administrador.", true, true)
			return &UpgradeResult{Success: true, Message: "Actualizado correctamente."}
		}
	}

	// Extract concise tail message on failure
	cleanLines := strings.Split(strings.ReplaceAll(outStr, "\r", "\n"), "\n")
	lastMeaningful := ""
	for i := len(cleanLines) - 1; i >= 0; i-- {
		t := strings.TrimSpace(cleanLines[i])
		if len(t) > 4 && strings.Trim(t, "-\\|/") != "" {
			lastMeaningful = t
			break
		}
	}
	if len(lastMeaningful) > 160 {
		lastMeaningful = lastMeaningful[:160] + "..."
	}
	if lastMeaningful == "" {
		lastMeaningful = "El instalador requiere cerrar la aplicación abierta antes de actualizar."
	}

	emit("error", 100, "", lastMeaningful, true, false)
	return &UpgradeResult{
		Success: false,
		Message: lastMeaningful,
	}
}

// UpgradeSoftwareByID upgrades a single software package silently in-app with streaming progress.
func UpgradeSoftwareByID(ctx context.Context, id, name string, onProgress func(SoftwareUpgradeProgress)) (*UpgradeResult, error) {
	if strings.TrimSpace(id) == "" {
		return nil, errors.New("ID de paquete vacío")
	}
	if strings.TrimSpace(name) == "" {
		name = id
	}
	res := runSilentWingetSingle(ctx, "upgrade", SoftwarePackageTarget{ID: id, Name: name}, 1, 1, onProgress)
	return res, nil
}

// UpgradeSoftwareBatch runs a sequential silent in-app upgrade queue across multiple packages,
// emitting per-package live progress and allowing clean cancellation.
func UpgradeSoftwareBatch(ctx context.Context, targets []SoftwarePackageTarget, onProgress func(SoftwareUpgradeProgress)) (*SoftwareBatchResult, error) {
	res := &SoftwareBatchResult{
		TotalRequested: len(targets),
		SucceededIDs:   []string{},
	}
	if len(targets) == 0 {
		res.Message = "No hay aplicaciones seleccionadas para actualizar."
		return res, nil
	}

	total := len(targets)
	for i, pkg := range targets {
		if ctx.Err() != nil {
			res.Cancelled = true
			break
		}
		one := runSilentWingetSingle(ctx, "upgrade", pkg, i+1, total, onProgress)
		if one.Success {
			res.SucceededCount++
			res.SucceededIDs = append(res.SucceededIDs, pkg.ID)
		} else {
			if ctx.Err() != nil {
				res.Cancelled = true
				break
			}
			res.FailedCount++
		}
	}

	if res.Cancelled {
		res.Message = fmt.Sprintf("Cola detenida: %d de %d aplicaciones actualizadas antes de cancelar.", res.SucceededCount, total)
	} else if res.FailedCount == 0 {
		res.Message = fmt.Sprintf("¡Listo! Se actualizaron las %d aplicaciones directamente dentro de Weight.", res.SucceededCount)
	} else {
		res.Message = fmt.Sprintf("Completado: %d actualizadas correctamente, %d no pudieron completarse (cierra la app si está en uso).", res.SucceededCount, res.FailedCount)
	}
	return res, nil
}

// InstallOfficialVendorTool downloads and installs an official OEM driver utility silently inside Weight.
func InstallOfficialVendorTool(ctx context.Context, wingetID string, onProgress func(SoftwareUpgradeProgress)) (*UpgradeResult, error) {
	if strings.TrimSpace(wingetID) == "" {
		return nil, errors.New("paquete no disponible")
	}
	res := runSilentWingetSingle(ctx, "install", SoftwarePackageTarget{ID: wingetID, Name: wingetID}, 1, 1, onProgress)
	if res.Success {
		res.Message = "Herramienta oficial instalada silenciosamente en tu equipo."
	}
	return res, nil
}
