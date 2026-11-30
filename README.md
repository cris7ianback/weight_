# Weight

Aplicación de escritorio minimalista para Windows construida con **Go + Wails**.

## Funciones
- **Discos**: escaneo concurrente de discos y carpetas con barras de peso relativo, navegación instantánea por subcarpetas y filtro rápido.
- **Repetidos**: detección de archivos idénticos byte a byte en 3 etapas (tamaño → hash parcial → SHA-256) con envío seguro a la Papelera.
- **Basura**: análisis y limpieza segura de temporales de Windows, Papelera, cachés de navegadores, cachés de desarrollo y residuos en Descargas.
- **Programas**: desinstalador con iconos reales de Windows, orden por peso/nombre/fecha y búsqueda en vivo.
- **Actualizaciones**: detección y actualización de software vía `winget`, auditoría de obsolescencia de drivers por hardware y herramientas oficiales de fabricantes.
- **Hardware**: ficha detallada del equipo (CPU, caché, GPU y VRAM real, módulos RAM, placa madre/BIOS, almacenamiento, red y audio).

## Compilación
```bash
wails build
```
El ejecutable se genera en `build/bin/weight.exe`.
