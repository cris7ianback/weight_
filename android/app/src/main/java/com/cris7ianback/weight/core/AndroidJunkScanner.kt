package com.cris7ianback.weight.core

import android.os.Environment
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.util.Locale

data class AndroidJunkItem(
    val id: String,
    val name: String,
    val path: String,
    val size: Long,
    val reason: String,
    val isDir: Boolean,
)

data class AndroidJunkCategory(
    val id: String,
    val name: String,
    val description: String,
    val isSafe: Boolean,
    val totalSize: Long,
    val items: List<AndroidJunkItem>,
)

data class AndroidJunkReport(
    val totalSize: Long,
    val totalItems: Int,
    val categories: List<AndroidJunkCategory>,
)

object AndroidJunkScanner {
    suspend fun scan(existingScan: ScanResult?): AndroidJunkReport = withContext(Dispatchers.IO) {
        val root = Environment.getExternalStorageDirectory()
        val categories = mutableListOf<AndroidJunkCategory>()

        // 1. Hidden .thumbnails caches (Safe)
        val thumbItems = mutableListOf<AndroidJunkItem>()
        val thumbDirs = listOf(
            File(root, "DCIM/.thumbnails"),
            File(root, "Pictures/.thumbnails"),
            File(root, "Movies/.thumbnails"),
        )
        for (dir in thumbDirs) {
            if (dir.exists() && dir.isDirectory) {
                val sz = dir.walkTopDown().filter { it.isFile }.sumOf { it.length() }
                if (sz > 1024L) {
                    thumbItems.add(
                        AndroidJunkItem(
                            id = dir.absolutePath,
                            name = "${dir.parentFile?.name ?: ""}/.thumbnails",
                            path = dir.absolutePath,
                            size = sz,
                            reason = "Caché regenerable de miniaturas de la galería",
                            isDir = true,
                        )
                    )
                }
            }
        }
        if (thumbItems.isNotEmpty()) {
            categories.add(
                AndroidJunkCategory(
                    id = "thumbnails",
                    name = "Miniaturas ocultas (.thumbnails)",
                    description = "Caché de miniaturas que Android regenera automáticamente.",
                    isSafe = true,
                    totalSize = thumbItems.sumOf { it.size },
                    items = thumbItems.sortedByDescending { it.size },
                )
            )
        }

        val allFiles = existingScan?.getAllFiles() ?: emptyList()

        // 2. Old APK installers (Safe)
        val apkExts = setOf("apk", "xapk", "apks")
        val apkItems = allFiles
            .filter { it.name.substringAfterLast('.', "").lowercase(Locale.US) in apkExts && it.size > 0L }
            .sortedByDescending { it.size }
            .take(100)
            .map {
                AndroidJunkItem(
                    id = it.path,
                    name = it.name,
                    path = it.path,
                    size = it.size,
                    reason = it.dirPath.removePrefix(root.absolutePath).ifEmpty { "/" },
                    isDir = false,
                )
            }
        if (apkItems.isNotEmpty()) {
            categories.add(
                AndroidJunkCategory(
                    id = "apks",
                    name = "Instaladores APK",
                    description = "Paquetes de instalación que ya no necesitas una vez instalada la app.",
                    isSafe = true,
                    totalSize = apkItems.sumOf { it.size },
                    items = apkItems,
                )
            )
        }

        // 3. Temp & leftover files (.tmp, .log, .bak, .crdownload, .part) (Safe)
        val tempExts = setOf("tmp", "temp", "log", "bak", "old", "crdownload", "part")
        val tempItems = allFiles
            .filter {
                val ext = it.name.substringAfterLast('.', "").lowercase(Locale.US)
                ext in tempExts && it.size >= 1024L
            }
            .sortedByDescending { it.size }
            .take(150)
            .map {
                AndroidJunkItem(
                    id = it.path,
                    name = it.name,
                    path = it.path,
                    size = it.size,
                    reason = "Archivo temporal o residual",
                    isDir = false,
                )
            }
        if (tempItems.isNotEmpty()) {
            categories.add(
                AndroidJunkCategory(
                    id = "temps",
                    name = "Temporales y registros",
                    description = "Archivos .tmp, .log, .bak y descargas incompletas.",
                    isSafe = true,
                    totalSize = tempItems.sumOf { it.size },
                    items = tempItems,
                )
            )
        }

        // 4. Empty directories (Safe)
        val emptyDirs = existingScan?.getEmptyDirs(150).orEmpty().map {
            AndroidJunkItem(
                id = it.path,
                name = it.name,
                path = it.path,
                size = 0L,
                reason = it.parentDir.removePrefix(root.absolutePath).ifEmpty { "/" },
                isDir = true,
            )
        }
        if (emptyDirs.isNotEmpty()) {
            categories.add(
                AndroidJunkCategory(
                    id = "empty_dirs",
                    name = "Carpetas vacías",
                    description = "Carpetas sin archivos ni subcarpetas acumuladas.",
                    isSafe = true,
                    totalSize = 0L,
                    items = emptyDirs,
                )
            )
        }

        // 5. Gallery Cleaner: Screenshots & Screen Recordings (Review)
        val screenshotItems = allFiles
            .filter { f ->
                val lowerDir = f.dirPath.lowercase(Locale.US)
                val lowerName = f.name.lowercase(Locale.US)
                f.size > 0L && (
                    lowerDir.contains("screenshot") ||
                        lowerDir.contains("captura") ||
                        lowerDir.contains("screenrecord") ||
                        lowerName.startsWith("screenshot_") ||
                        lowerName.startsWith("screen_recording")
                    )
            }
            .sortedByDescending { it.size }
            .take(120)
            .map {
                AndroidJunkItem(
                    id = it.path,
                    name = it.name,
                    path = it.path,
                    size = it.size,
                    reason = "Captura / Grabación · ${formatDate(it.lastModified)}",
                    isDir = false,
                )
            }
        if (screenshotItems.isNotEmpty()) {
            categories.add(
                AndroidJunkCategory(
                    id = "screenshots",
                    name = "Capturas y grabaciones de pantalla",
                    description = "Capturas y grabaciones acumuladas en la galería (revisa antes de borrar).",
                    isSafe = false,
                    totalSize = screenshotItems.sumOf { it.size },
                    items = screenshotItems,
                )
            )
        }

        // 6. Giant Videos (>= 100 MB) (Review)
        val giantVideoItems = allFiles
            .filter { f ->
                classifyFileType(f.name) == "Videos" && f.size >= 100L * 1024 * 1024
            }
            .sortedByDescending { it.size }
            .take(60)
            .map {
                AndroidJunkItem(
                    id = it.path,
                    name = it.name,
                    path = it.path,
                    size = it.size,
                    reason = "${it.dirPath.removePrefix(root.absolutePath).ifEmpty { "/" }} · ${formatDate(it.lastModified)}",
                    isDir = false,
                )
            }
        if (giantVideoItems.isNotEmpty()) {
            categories.add(
                AndroidJunkCategory(
                    id = "giant_videos",
                    name = "Videos gigantes (+100 MB)",
                    description = "Videos muy pesados que ocupan gran parte del almacenamiento.",
                    isSafe = false,
                    totalSize = giantVideoItems.sumOf { it.size },
                    items = giantVideoItems,
                )
            )
        }

        // 7. Heavy WhatsApp & Telegram media (>= 2 MB) (Review)
        val msgItems = allFiles
            .filter { f ->
                val lowerPath = f.dirPath.lowercase(Locale.US)
                f.size >= 2L * 1024 * 1024 &&
                    (lowerPath.contains("whatsapp") || lowerPath.contains("telegram"))
            }
            .sortedByDescending { it.size }
            .take(120)
            .map {
                val appLabel = if (it.dirPath.lowercase(Locale.US).contains("whatsapp")) "WhatsApp" else "Telegram"
                AndroidJunkItem(
                    id = it.path,
                    name = it.name,
                    path = it.path,
                    size = it.size,
                    reason = "$appLabel · ${formatDate(it.lastModified)}",
                    isDir = false,
                )
            }
        if (msgItems.isNotEmpty()) {
            categories.add(
                AndroidJunkCategory(
                    id = "messaging",
                    name = "Medios pesados de WhatsApp y Telegram",
                    description = "Videos, audios y documentos de +2 MB acumulados (revisa antes de borrar).",
                    isSafe = false,
                    totalSize = msgItems.sumOf { it.size },
                    items = msgItems,
                )
            )
        }

        val sortedCats = categories.sortedWith(
            compareByDescending<AndroidJunkCategory> { it.isSafe }
                .thenByDescending { it.totalSize }
        )
        AndroidJunkReport(
            totalSize = sortedCats.sumOf { it.totalSize },
            totalItems = sortedCats.sumOf { it.items.size },
            categories = sortedCats,
        )
    }
}
