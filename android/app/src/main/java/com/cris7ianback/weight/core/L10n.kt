package com.cris7ianback.weight.core

import java.util.Locale

/**
 * Lightweight automatic localization driven by the device's system language.
 * Supports Spanish ("es"), Portuguese ("pt"), and English (default fallback).
 */
object L10n {
    fun t(es: String, en: String, pt: String = en): String {
        return when (Locale.getDefault().language.lowercase(Locale.US)) {
            "es" -> es
            "pt" -> pt
            else -> en
        }
    }

    fun fileTypeLabel(canonical: String): String = when (canonical) {
        "Todos" -> t("Todos", "All", "Todos")
        "Videos" -> t("Videos", "Videos", "Vídeos")
        "Imágenes" -> t("Imágenes", "Images", "Imagens")
        "Audio" -> t("Audio", "Audio", "Áudio")
        "Comprimidos" -> t("Comprimidos", "Archives", "Compactados")
        "APKs y Juegos" -> t("APKs y Juegos", "APKs & Games", "APKs e Jogos")
        "Documentos" -> t("Documentos", "Documents", "Documentos")
        "Otros" -> t("Otros", "Other", "Outros")
        else -> canonical
    }
}
