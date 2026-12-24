package com.cris7ianback.weight.core

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL

data class AndroidAppUpdate(
    val updateAvailable: Boolean,
    val currentVersion: String,
    val latestVersion: String,
    val downloadUrl: String,
    val releaseNotes: String = "",
)

object AppUpdater {
    const val CURRENT_VERSION = "1.2.0"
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
                connectTimeout = 6000
                readTimeout = 6000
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
                    releaseNotes = rel.optString("body", ""),
                )
            }
            fallback
        } catch (_: Exception) {
            fallback
        }
    }

    fun canInstallPackages(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.packageManager.canRequestPackageInstalls()
        } else {
            true
        }
    }

    fun openInstallUnknownAppsSettings(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        }
    }

    suspend fun downloadApk(
        context: Context,
        downloadUrl: String,
        onProgress: (Int) -> Unit,
    ): File = withContext(Dispatchers.IO) {
        val updatesDir = File(context.cacheDir, "updates").apply { mkdirs() }
        val outFile = File(updatesDir, "weight-update.apk")
        if (outFile.exists()) outFile.delete()

        // Follow redirects (GitHub release asset URLs redirect to CDN)
        var currentUrl = downloadUrl
        var conn: HttpURLConnection
        var redirects = 0
        while (true) {
            conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = 15000
                readTimeout = 30000
                setRequestProperty("User-Agent", "Weight-Android/$CURRENT_VERSION")
            }
            val code = conn.responseCode
            if (code in 300..399 && redirects < 5) {
                val loc = conn.getHeaderField("Location") ?: break
                conn.disconnect()
                currentUrl = loc
                redirects++
            } else {
                break
            }
        }

        if (conn.responseCode != 200) {
            throw RuntimeException("Error HTTP ${conn.responseCode} descargando actualización")
        }

        val totalBytes = conn.contentLengthLong
        var downloaded = 0L
        var lastPct = -1

        conn.inputStream.use { input ->
            FileOutputStream(outFile).use { output ->
                val buf = ByteArray(32 * 1024)
                while (true) {
                    val n = input.read(buf)
                    if (n <= 0) break
                    output.write(buf, 0, n)
                    downloaded += n
                    if (totalBytes > 0) {
                        val pct = ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 100)
                        if (pct != lastPct) {
                            lastPct = pct
                            onProgress(pct)
                        }
                    }
                }
            }
        }
        onProgress(100)
        outFile
    }

    fun launchApkInstaller(context: Context, apkFile: File) {
        val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            apkFile,
        )
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }
}
