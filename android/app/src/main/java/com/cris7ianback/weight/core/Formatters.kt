package com.cris7ianback.weight.core

import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.ln
import kotlin.math.pow

fun formatBytes(bytes: Long): String {
    if (bytes <= 0L) return "0 B"
    val units = arrayOf("B", "KB", "MB", "GB", "TB")
    val exp = (ln(bytes.toDouble()) / ln(1024.0)).toInt().coerceIn(0, units.lastIndex)
    val value = bytes / 1024.0.pow(exp.toDouble())
    return when {
        exp == 0 -> "$bytes B"
        value >= 100 -> String.format(Locale.US, "%.1f %s", value, units[exp])
        else -> String.format(Locale.US, "%.2f %s", value, units[exp])
    }
}

fun formatNumber(n: Long): String = NumberFormat.getIntegerInstance(Locale("es", "ES")).format(n)

fun formatDate(epochMillis: Long): String {
    if (epochMillis <= 0L) return "—"
    return SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(epochMillis))
}

fun classifyFileType(name: String): String {
    val ext = name.substringAfterLast('.', "").lowercase(Locale.US)
    return when (ext) {
        "mp4", "mkv", "avi", "mov", "webm", "3gp", "m4v" -> "Videos"
        "jpg", "jpeg", "png", "webp", "gif", "heic", "bmp", "svg", "dng", "raw" -> "Imágenes"
        "mp3", "wav", "flac", "aac", "ogg", "m4a", "opus" -> "Audio"
        "zip", "rar", "7z", "tar", "gz", "iso" -> "Comprimidos"
        "apk", "apks", "xapk", "obb" -> "APKs y Juegos"
        "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "md", "csv", "epub" -> "Documentos"
        else -> "Otros"
    }
}
