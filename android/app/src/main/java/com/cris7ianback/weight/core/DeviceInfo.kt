package com.cris7ianback.weight.core

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.util.DisplayMetrics
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.io.File
import java.util.Locale

data class RamOptimizeResult(
    val appsTrimmed: Int,
    val freedBytes: Long,
    val usedBeforeBytes: Long,
    val usedAfterBytes: Long,
    val totalRamBytes: Long,
)

data class InstalledAppInfo(
    val packageName: String,
    val name: String,
    val version: String,
    val apkSizeBytes: Long,
    val icon: Bitmap?,
)

data class DeviceHardwareReport(
    val manufacturer: String,
    val model: String,
    val brand: String,
    val androidVersion: String,
    val sdkInt: Int,
    val securityPatch: String,
    val cpuCores: Int,
    val cpuAbis: String,
    val totalRamBytes: Long,
    val usedRamBytes: Long,
    val freeRamBytes: Long,
    val totalStorageBytes: Long,
    val usedStorageBytes: Long,
    val freeStorageBytes: Long,
    val batteryPercent: Int,
    val batteryStatus: String,
    val batteryTempC: Float,
    val batteryVoltageV: Float,
    val batteryHealth: String,
    val screenResolution: String,
    val screenDpi: Int,
    val refreshRateHz: Int,
)

object DeviceInspector {
    private fun drawableToBitmap(drawable: Drawable, sizePx: Int = 72): Bitmap? = try {
        if (drawable is BitmapDrawable && drawable.bitmap != null) {
            drawable.bitmap
        } else {
            val bmp = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bmp)
            drawable.setBounds(0, 0, canvas.width, canvas.height)
            drawable.draw(canvas)
            bmp
        }
    } catch (_: Exception) {
        null
    }

    suspend fun getInstalledUserApps(context: Context): List<InstalledAppInfo> = withContext(Dispatchers.IO) {
        val pm = context.packageManager
        val flags = PackageManager.GET_META_DATA
        val apps = pm.getInstalledApplications(flags)
        val selfPkg = context.packageName

        apps.asSequence()
            .filter { app ->
                app.packageName != selfPkg &&
                    ((app.flags and ApplicationInfo.FLAG_SYSTEM) == 0 ||
                        (app.flags and ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0)
            }
            .mapNotNull { app ->
                try {
                    val label = pm.getApplicationLabel(app)?.toString()?.trim().orEmpty()
                    if (label.isEmpty()) return@mapNotNull null
                    val pkgInfo = pm.getPackageInfo(app.packageName, 0)
                    val ver = pkgInfo.versionName ?: "—"
                    val apkSize = try {
                        File(app.sourceDir).length().coerceAtLeast(0L)
                    } catch (_: Exception) {
                        0L
                    }
                    val iconBmp = try {
                        drawableToBitmap(pm.getApplicationIcon(app))
                    } catch (_: Exception) {
                        null
                    }
                    InstalledAppInfo(
                        packageName = app.packageName,
                        name = label,
                        version = ver,
                        apkSizeBytes = apkSize,
                        icon = iconBmp,
                    )
                } catch (_: Exception) {
                    null
                }
            }
            .sortedWith(compareByDescending<InstalledAppInfo> { it.apkSizeBytes }.thenBy { it.name.lowercase(Locale.US) })
            .toList()
    }

    fun getStorageStats(): Triple<Long, Long, Long> {
        val stat = StatFs(Environment.getExternalStorageDirectory().path)
        val total = stat.totalBytes
        val free = stat.availableBytes
        val used = (total - free).coerceAtLeast(0L)
        return Triple(total, used, free)
    }

    suspend fun getHardwareReport(context: Context): DeviceHardwareReport = withContext(Dispatchers.IO) {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val memInfo = ActivityManager.MemoryInfo()
        am.getMemoryInfo(memInfo)
        val totalRam = memInfo.totalMem
        val freeRam = memInfo.availMem
        val usedRam = (totalRam - freeRam).coerceAtLeast(0L)

        val (totalSt, usedSt, freeSt) = getStorageStats()

        val batIntent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = batIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = batIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val batPct = if (level >= 0 && scale > 0) (level * 100) / scale else 0
        val batTempC = (batIntent?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) ?: 0) / 10f
        val batVoltV = (batIntent?.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 0) ?: 0) / 1000f
        val batStatus = when (batIntent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1)) {
            BatteryManager.BATTERY_STATUS_CHARGING -> L10n.t("Cargando", "Charging", "Carregando")
            BatteryManager.BATTERY_STATUS_FULL -> L10n.t("Completa", "Full", "Completa")
            BatteryManager.BATTERY_STATUS_DISCHARGING -> L10n.t("En batería", "Discharging", "Na bateria")
            else -> L10n.t("Conectada", "Plugged in", "Conectada")
        }
        val batHealth = when (batIntent?.getIntExtra(BatteryManager.EXTRA_HEALTH, -1)) {
            BatteryManager.BATTERY_HEALTH_GOOD -> L10n.t("Buena", "Good", "Boa")
            BatteryManager.BATTERY_HEALTH_OVERHEAT -> L10n.t("Sobrecalentada", "Overheat", "Superaquecida")
            BatteryManager.BATTERY_HEALTH_DEAD -> L10n.t("Degradada", "Dead", "Degradada")
            BatteryManager.BATTERY_HEALTH_COLD -> L10n.t("Fría", "Cold", "Fria")
            else -> L10n.t("Normal", "Normal", "Normal")
        }

        val dm: DisplayMetrics = context.resources.displayMetrics
        val hz = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                context.display?.refreshRate?.toInt() ?: 60
            } else {
                60
            }
        } catch (_: Exception) {
            60
        }

        DeviceHardwareReport(
            manufacturer = Build.MANUFACTURER.replaceFirstChar { it.uppercase() },
            model = Build.MODEL,
            brand = Build.BRAND.replaceFirstChar { it.uppercase() },
            androidVersion = Build.VERSION.RELEASE ?: "—",
            sdkInt = Build.VERSION.SDK_INT,
            securityPatch = Build.VERSION.SECURITY_PATCH ?: "—",
            cpuCores = Runtime.getRuntime().availableProcessors(),
            cpuAbis = Build.SUPPORTED_ABIS.joinToString(", "),
            totalRamBytes = totalRam,
            usedRamBytes = usedRam,
            freeRamBytes = freeRam,
            totalStorageBytes = totalSt,
            usedStorageBytes = usedSt,
            freeStorageBytes = freeSt,
            batteryPercent = batPct,
            batteryStatus = batStatus,
            batteryTempC = batTempC,
            batteryVoltageV = batVoltV,
            batteryHealth = batHealth,
            screenResolution = "${dm.widthPixels} × ${dm.heightPixels}",
            screenDpi = dm.densityDpi,
            refreshRateHz = hz,
        )
    }

    suspend fun optimizeRamAndBackgroundProcesses(context: Context): RamOptimizeResult = withContext(Dispatchers.IO) {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val beforeInfo = ActivityManager.MemoryInfo()
        am.getMemoryInfo(beforeInfo)
        val totalRam = beforeInfo.totalMem
        val usedBefore = (totalRam - beforeInfo.availMem).coerceAtLeast(0L)

        val pm = context.packageManager
        val selfPkg = context.packageName
        var trimmed = 0
        try {
            val installed = pm.getInstalledApplications(PackageManager.GET_META_DATA)
            for (app in installed) {
                if (app.packageName == selfPkg) continue
                val isUserOrUpdated = (app.flags and ApplicationInfo.FLAG_SYSTEM) == 0 ||
                    (app.flags and ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0
                if (isUserOrUpdated) {
                    try {
                        am.killBackgroundProcesses(app.packageName)
                        trimmed++
                    } catch (_: Exception) {
                    }
                }
            }
        } catch (_: Exception) {
        }

        try {
            Runtime.getRuntime().gc()
        } catch (_: Exception) {
        }
        delay(350)

        val afterInfo = ActivityManager.MemoryInfo()
        am.getMemoryInfo(afterInfo)
        val usedAfter = (totalRam - afterInfo.availMem).coerceAtLeast(0L)
        val freed = (usedBefore - usedAfter).coerceAtLeast(0L)

        RamOptimizeResult(
            appsTrimmed = trimmed,
            freedBytes = freed,
            usedBeforeBytes = usedBefore,
            usedAfterBytes = usedAfter,
            totalRamBytes = totalRam,
        )
    }
}
