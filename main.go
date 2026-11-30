package main

import (
	"embed"
	"os"
	"path/filepath"
	"strings"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
)

//go:embed all:frontend/dist
var assets embed.FS

func resolveInitialScanArg() string {
	for _, arg := range os.Args[1:] {
		trimmed := strings.Trim(strings.TrimSpace(arg), `"`)
		if trimmed == "" || strings.HasPrefix(trimmed, "-") {
			continue
		}
		clean := filepath.Clean(trimmed)
		if st, err := os.Stat(clean); err == nil && st.IsDir() {
			return clean
		}
	}
	return ""
}

func main() {
	app := NewApp(resolveInitialScanArg())

	err := wails.Run(&options.App{
		Title:     "Weight — Espacio, Limpieza y Sistema",
		Width:     1200,
		Height:    780,
		MinWidth:  880,
		MinHeight: 560,
		AssetServer: &assetserver.Options{
			Assets: assets,
		},
		BackgroundColour: &options.RGBA{R: 10, G: 10, B: 12, A: 1},
		OnStartup:        app.startup,
		Bind: []interface{}{
			app,
		},
	})

	if err != nil {
		println("Error:", err.Error())
	}
}
