package com.cris7ianback.weight.core

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL

data class AndroidAppUpdate(
    val updateAvailable: Boolean,
    val currentVersion: String,
    val latestVersion: String,
    val downloadUrl: String,
)

object AppUpdater {
    const val CURRENT_VERSION = "1.1.0"
    private const val RELEASES_URL = "https://api.github.com/repos/cris7ianback/weight_/releases?per_page=10"

    private fun compareSemver(a: String, b: String): Int {
        fun parse(s: String): IntArray {
            val clean = s.removePrefix("android-v").removePrefix("v").trim()
            val parts = clean.split(".")
            return IntArray(3) { idx ->
                parts.getOrNull(idx)?.substringBefore("-")?.toIntOrNull() ?: 0
            }
        }
        val va = parse(a)
        val vb = parse(b)
        for (i in 0..2) {
            if (va[i] != vb[i]) return va[i].compareTo(vb[i])
        }
        return 0
    }

    suspend fun checkForUpdate(): AndroidAppUpdate = withContext(Dispatchers.IO) {
        val fallback = AndroidAppUpdate(false, CURRENT_VERSION, CURRENT_VERSION, "")
        try {
            val conn = (URL(RELEASES_URL).openConnection() as HttpURLConnection).apply {
                connectTimeout = 5000
                readTimeout = 5000
                setRequestProperty("User-Agent", "Weight-Android/$CURRENT_VERSION")
                setRequestProperty("Accept", "application/vnd.github+json")
            }
            if (conn.responseCode != 200) return@withContext fallback
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            val arr = JSONArray(body)

            for (i in 0 until arr.length()) {
                val rel = arr.getJSONObject(i)
                val tag = rel.optString("tag_name", "")
                if (!tag.startsWith("android-v")) continue
                val latestVer = tag.removePrefix("android-v")
                var dlUrl = rel.optString("html_url", "")
                val assets = rel.optJSONArray("assets")
                if (assets != null) {
                    for (j in 0 until assets.length()) {
                        val asset = assets.getJSONObject(j)
                        if (asset.optString("name", "").endsWith(".apk", ignoreCase = true)) {
                            dlUrl = asset.optString("browser_download_url", dlUrl)
                            break
                        }
                    }
                }
                val hasNewer = compareSemver(CURRENT_VERSION, latestVer) < 0
                return@withContext AndroidAppUpdate(
                    updateAvailable = hasNewer,
                    currentVersion = CURRENT_VERSION,
                    latestVersion = latestVer,
                    downloadUrl = dlUrl,
                )
            }
            fallback
        } catch (_: Exception) {
            fallback
        }
    }
}
