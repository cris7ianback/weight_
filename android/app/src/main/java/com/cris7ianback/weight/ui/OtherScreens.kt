package com.cris7ianback.weight.ui

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.Settings
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Bolt
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cris7ianback.weight.core.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private fun loadThumbnail(path: String, reqSize: Int = 96): Bitmap? = try {
    val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(path, opts)
    var sample = 1
    while (opts.outWidth / sample > reqSize * 2 || opts.outHeight / sample > reqSize * 2) {
        sample *= 2
    }
    val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sample }
    BitmapFactory.decodeFile(path, decodeOpts)
} catch (_: Exception) {
    null
}

@Composable
fun DuplicatesScreen(
    scanResult: ScanResult?,
    dupScanning: Boolean,
    dupResult: DuplicateScanResult?,
    isPro: Boolean,
    onRequestPro: () -> Unit,
    onFindDuplicates: () -> Unit,
    onDeletePaths: (List<String>) -> Unit,
) {
    val cs = MaterialTheme.colorScheme
    var selected by remember(dupResult) { mutableStateOf(setOf<String>()) }
    var activeFilter by remember { mutableStateOf("Todos") }
    var showConfirm by remember { mutableStateOf(false) }

    if (scanResult == null) {
        Box(modifier = Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
            Text(
                L10n.t(
                    "Primero escanea el almacenamiento en la pestaña Espacio.",
                    "Scan your storage first in the Storage tab.",
                    "Primeiro analise o armazenamento na aba Espaço.",
                ),
                color = cs.onSurfaceVariant,
                fontSize = 13.sp,
            )
        }
        return
    }

    if (dupScanning) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                CircularProgressIndicator(modifier = Modifier.size(26.dp), strokeWidth = 2.5.dp)
                Text(L10n.t("Comparando archivos (SHA-256)...", "Comparing files (SHA-256)...", "Comparando arquivos (SHA-256)..."), fontSize = 13.sp, color = cs.onSurfaceVariant)
            }
        }
        return
    }

    if (dupResult == null) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Button(onClick = onFindDuplicates, shape = RoundedCornerShape(8.dp)) {
                Text(L10n.t("Buscar archivos repetidos", "Find duplicate files", "Buscar arquivos duplicados"))
            }
        }
        return
    }

    if (dupResult.groups.isEmpty()) {
        Box(modifier = Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
            Text(L10n.t("Sin archivos repetidos (>10 KB).", "No duplicate files (>10 KB).", "Nenhum arquivo duplicado (>10 KB)."), color = cs.onSurfaceVariant, fontSize = 14.sp)
        }
        return
    }

    val filterCategories = listOf("Todos", "Imágenes", "Videos", "Documentos", "APKs y Juegos", "Audio", "Otros")
    val visibleGroups = remember(dupResult, activeFilter) {
        if (activeFilter == "Todos") dupResult.groups
        else dupResult.groups.filter { classifyFileType(it.files.first().name) == activeFilter }
    }

    val selectedBytes = remember(dupResult, selected) {
        var sum = 0L
        for (g in dupResult.groups) {
            for (f in g.files) {
                if (f.path in selected) sum += g.size
            }
        }
        sum
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Surface(
            color = cs.surface,
            border = BorderStroke(1.dp, cs.outline),
            shape = RoundedCornerShape(10.dp),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(L10n.t("Espacio desperdiciado en repetidos", "Space wasted by duplicates", "Espaço desperdiçado em duplicados"), fontSize = 11.sp, color = cs.onSurfaceVariant)
                Text(
                    formatBytes(dupResult.totalWastedBytes),
                    fontSize = 22.sp,
                    fontWeight = FontWeight.SemiBold,
                    fontFamily = FontFamily.Monospace,
                )
                Text(
                    "${dupResult.totalGroups} ${L10n.t("grupos", "groups", "grupos")} · ${dupResult.totalExtraFiles} ${L10n.t("copias extra", "extra copies", "cópias extras")}",
                    fontSize = 12.sp,
                    color = cs.onSurfaceVariant,
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    OutlinedButton(
                        onClick = {
                            if (!isPro) {
                                onRequestPro()
                            } else {
                                val auto = mutableSetOf<String>()
                                for (g in visibleGroups) {
                                    g.files.drop(1).forEach { auto.add(it.path) }
                                }
                                selected = auto
                            }
                        },
                        shape = RoundedCornerShape(8.dp),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                    ) {
                        val keepLbl = L10n.t("Conservar 1 de c/u", "Keep 1 of each", "Manter 1 de cada")
                        Text(if (isPro) keepLbl else "$keepLbl · Pro", fontSize = 12.sp)
                    }
                    if (selected.isNotEmpty()) {
                        TextButton(
                            onClick = { selected = emptySet() },
                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp),
                        ) {
                            Text(L10n.t("Ninguno", "None", "Nenhum"), fontSize = 12.sp)
                        }
                    }
                    Button(
                        onClick = { showConfirm = true },
                        enabled = selected.isNotEmpty(),
                        shape = RoundedCornerShape(8.dp),
                    ) {
                        Text("${L10n.t("Eliminar", "Delete", "Excluir")} (${formatBytes(selectedBytes)})", fontSize = 12.sp)
                    }
                }
            }
        }

        // Category filter chips
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            filterCategories.forEach { cat ->
                FilterChip(
                    selected = activeFilter == cat,
                    onClick = { activeFilter = cat },
                    label = { Text(L10n.fileTypeLabel(cat), fontSize = 12.sp) },
                )
            }
        }

        LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            items(visibleGroups, key = { it.id }) { g ->
                val isImage = classifyFileType(g.files.first().name) == "Imágenes"
                var thumb by remember(g.id) { mutableStateOf<Bitmap?>(null) }
                if (isImage) {
                    LaunchedEffect(g.id) {
                        thumb = withContext(Dispatchers.IO) { loadThumbnail(g.files.first().path) }
                    }
                }
                Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (thumb != null) {
                            Image(
                                bitmap = thumb!!.asImageBitmap(),
                                contentDescription = null,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier.size(42.dp).clip(RoundedCornerShape(6.dp)),
                            )
                        }
                        Text(
                            "${g.files.first().name} (×${g.files.size})",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Text(
                            formatBytes(g.wastedBytes),
                            fontSize = 12.sp,
                            fontFamily = FontFamily.Monospace,
                            color = cs.onSurfaceVariant,
                        )
                    }
                    Spacer(Modifier.height(4.dp))
                    g.files.forEachIndexed { idx, f ->
                        val isChecked = f.path in selected
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Checkbox(
                                checked = isChecked,
                                onCheckedChange = { checked ->
                                    selected = if (checked) selected + f.path else selected - f.path
                                },
                            )
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    if (idx == 0) "${f.name} · Original" else f.name,
                                    fontSize = 12.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    f.dirPath.removePrefix("/storage/emulated/0").ifEmpty { "/" },
                                    fontSize = 11.sp,
                                    color = cs.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
                HorizontalDivider(color = cs.outline)
            }
        }
    }

    if (showConfirm) {
        AlertDialog(
            onDismissRequest = { showConfirm = false },
            title = { Text(L10n.t("Eliminar copias repetidas", "Delete duplicate copies", "Excluir cópias duplicadas")) },
            text = {
                Text(
                    L10n.t(
                        "Se eliminarán ${selected.size} archivos (${formatBytes(selectedBytes)}) permanentemente.",
                        "${selected.size} files (${formatBytes(selectedBytes)}) will be permanently deleted.",
                        "${selected.size} arquivos (${formatBytes(selectedBytes)}) serão excluídos permanentemente.",
                    )
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        onDeletePaths(selected.toList())
                        selected = emptySet()
                        showConfirm = false
                    },
                ) {
                    Text(L10n.t("Eliminar", "Delete", "Excluir"), color = cs.error)
                }
            },
            dismissButton = {
                TextButton(onClick = { showConfirm = false }) { Text(L10n.t("Cancelar", "Cancel", "Cancelar")) }
            },
        )
    }
}

@Composable
fun AppsScreen(
    loading: Boolean,
    apps: List<InstalledAppInfo>,
) {
    val cs = MaterialTheme.colorScheme
    val context = LocalContext.current
    var query by remember { mutableStateOf("") }
    var sortByName by remember { mutableStateOf(false) }

    if (loading) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(modifier = Modifier.size(26.dp), strokeWidth = 2.5.dp)
        }
        return
    }

    val filtered = remember(apps, query, sortByName) {
        val q = query.trim()
        val base = if (q.isEmpty()) apps else apps.filter {
            it.name.contains(q, ignoreCase = true) || it.packageName.contains(q, ignoreCase = true)
        }
        if (sortByName) base.sortedBy { it.name.lowercase() } else base.sortedByDescending { it.apkSizeBytes }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text("${L10n.t("Buscar app", "Search apps", "Buscar app")} (${apps.size})...", fontSize = 13.sp) },
                leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null, modifier = Modifier.size(18.dp)) },
                singleLine = true,
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier.weight(1f),
            )
            FilterChip(
                selected = !sortByName,
                onClick = { sortByName = false },
                label = { Text(L10n.t("Peso", "Size", "Tamanho"), fontSize = 12.sp) },
            )
            FilterChip(
                selected = sortByName,
                onClick = { sortByName = true },
                label = { Text("A–Z", fontSize = 12.sp) },
            )
        }

        HorizontalDivider(color = cs.outline)

        LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            items(filtered, key = { it.packageName }) { app ->
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(38.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(cs.surface),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (app.icon != null) {
                            Image(
                                bitmap = app.icon.asImageBitmap(),
                                contentDescription = null,
                                modifier = Modifier.size(30.dp),
                            )
                        } else {
                            Text(app.name.take(1).uppercase(), fontWeight = FontWeight.SemiBold)
                        }
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(app.name, fontSize = 13.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(
                            "v${app.version} · ${formatBytes(app.apkSizeBytes)}",
                            fontSize = 11.sp,
                            color = cs.onSurfaceVariant,
                            fontFamily = FontFamily.Monospace,
                        )
                    }
                    IconButton(
                        onClick = {
                            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                                data = Uri.parse("package:${app.packageName}")
                            }
                            context.startActivity(intent)
                        },
                        modifier = Modifier.size(34.dp),
                    ) {
                        Icon(Icons.Outlined.Info, contentDescription = "Info / Caché", tint = cs.onSurfaceVariant, modifier = Modifier.size(18.dp))
                    }
                    IconButton(
                        onClick = {
                            val intent = Intent(Intent.ACTION_DELETE).apply {
                                data = Uri.parse("package:${app.packageName}")
                            }
                            context.startActivity(intent)
                        },
                        modifier = Modifier.size(34.dp),
                    ) {
                        Icon(Icons.Outlined.DeleteOutline, contentDescription = "Desinstalar", tint = cs.error, modifier = Modifier.size(18.dp))
                    }
                }
                HorizontalDivider(color = cs.outline.copy(alpha = 0.5f))
            }
        }
    }
}

@Composable
fun HardwareScreen(
    loading: Boolean,
    report: DeviceHardwareReport?,
    isWideScreen: Boolean,
    isPlayStore: Boolean,
    isPro: Boolean,
    proPriceLabel: String,
    onRequestPro: () -> Unit,
    onRestorePro: () -> Unit,
    onRefreshHardware: () -> Unit,
    appUpdate: AndroidAppUpdate?,
    checkingUpdate: Boolean,
    updatingApk: Boolean,
    updateProgress: Int,
    onCheckUpdate: () -> Unit,
    onInstallUpdate: () -> Unit,
) {
    val cs = MaterialTheme.colorScheme
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var optimizingRam by remember { mutableStateOf(false) }
    var ramOptResult by remember { mutableStateOf<RamOptimizeResult?>(null) }
    if (loading || report == null) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(modifier = Modifier.size(26.dp), strokeWidth = 2.5.dp)
        }
        return
    }

    val ramPct = if (report.totalRamBytes > 0) (report.usedRamBytes.toFloat() / report.totalRamBytes.toFloat()).coerceIn(0f, 1f) else 0f
    val stPct = if (report.totalStorageBytes > 0) (report.usedStorageBytes.toFloat() / report.totalStorageBytes.toFloat()).coerceIn(0f, 1f) else 0f

    val cards = listOf<@Composable (Modifier) -> Unit>(
        { mod ->
            HwCard(
                mod,
                L10n.t("DISPOSITIVO Y SISTEMA", "DEVICE & SYSTEM", "DISPOSITIVO E SISTEMA"),
                "${report.manufacturer} ${report.model}",
                "Android ${report.androidVersion} (API ${report.sdkInt}) · ${L10n.t("Parche", "Patch", "Patch")} ${report.securityPatch}",
            )
        },
        { mod ->
            HwCard(
                mod,
                L10n.t("PROCESADOR Y PANTALLA", "CPU & DISPLAY", "PROCESSADOR E TELA"),
                "${report.cpuCores} ${L10n.t("núcleos", "cores", "núcleos")} · ${report.screenResolution}",
                "${report.refreshRateHz} Hz · ${report.screenDpi} dpi · ${report.cpuAbis}",
            )
        },
        { mod ->
            HwProgressCard(
                mod,
                L10n.t("MEMORIA RAM", "RAM MEMORY", "MEMÓRIA RAM"),
                "${formatBytes(report.usedRamBytes)} / ${formatBytes(report.totalRamBytes)}",
                "${formatBytes(report.freeRamBytes)} ${L10n.t("libres", "free", "livres")} (${(ramPct * 100).toInt()}% ${L10n.t("usado", "used", "usado")})",
                ramPct,
            )
        },
        { mod ->
            HwProgressCard(
                mod,
                L10n.t("ALMACENAMIENTO", "STORAGE", "ARMAZENAMENTO"),
                "${formatBytes(report.usedStorageBytes)} / ${formatBytes(report.totalStorageBytes)}",
                "${formatBytes(report.freeStorageBytes)} ${L10n.t("libres", "free", "livres")} (${(stPct * 100).toInt()}% ${L10n.t("usado", "used", "usado")})",
                stPct,
            )
        },
        { mod ->
            HwCard(
                mod,
                L10n.t("BATERÍA", "BATTERY", "BATERIA"),
                "${report.batteryPercent}% · ${report.batteryStatus}",
                "${L10n.t("Salud", "Health", "Saúde")}: ${report.batteryHealth} · ${String.format("%.1f °C", report.batteryTempC)} · ${String.format("%.2f V", report.batteryVoltageV)}",
            )
        },
    )

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // RAM & Background Process Optimizer Card
        Surface(
            modifier = Modifier.fillMaxWidth(),
            color = cs.surface,
            border = BorderStroke(1.dp, cs.outline),
            shape = RoundedCornerShape(10.dp),
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        L10n.t("OPTIMIZAR RAM Y PROCESOS", "RAM & PROCESS OPTIMIZER", "OTIMIZAR RAM E PROCESSOS"),
                        fontSize = 11.sp,
                        color = cs.onSurfaceVariant,
                        letterSpacing = 0.6.sp,
                    )
                    Text(
                        "${(ramPct * 100).toInt()}% ${L10n.t("usado", "used", "usado")}",
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace,
                        color = cs.onSurfaceVariant,
                    )
                }
                Text(
                    "${formatBytes(report.usedRamBytes)} / ${formatBytes(report.totalRamBytes)}",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    fontFamily = FontFamily.Monospace,
                )
                LinearProgressIndicator(
                    progress = { ramPct },
                    modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(99.dp)),
                    color = cs.primary,
                    trackColor = cs.surfaceVariant,
                )
                Button(
                    onClick = {
                        if (!optimizingRam) {
                            scope.launch {
                                optimizingRam = true
                                try {
                                    ramOptResult = DeviceInspector.optimizeRamAndBackgroundProcesses(context)
                                    onRefreshHardware()
                                } finally {
                                    optimizingRam = false
                                }
                            }
                        }
                    },
                    enabled = !optimizingRam,
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier.fillMaxWidth().height(42.dp),
                ) {
                    if (optimizingRam) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(16.dp),
                            strokeWidth = 2.dp,
                            color = cs.onPrimary,
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(L10n.t("Optimizando RAM...", "Optimizing RAM...", "Otimizando RAM..."), fontSize = 13.sp)
                    } else {
                        Icon(Icons.Outlined.Bolt, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(L10n.t("Optimizar RAM", "Optimize RAM", "Otimizar RAM"), fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
                val opt = ramOptResult
                if (opt != null) {
                    val freedTxt = if (opt.freedBytes > 1024L * 1024L) {
                        "${formatBytes(opt.freedBytes)} ${L10n.t("liberados", "freed", "liberados")}"
                    } else {
                        L10n.t("RAM ya estaba optimizada", "RAM was already optimal", "RAM já estava otimizada")
                    }
                    Text(
                        "✓ ${opt.appsTrimmed} ${L10n.t("apps en 2.º plano cerradas", "background apps trimmed", "apps em 2º plano encerrados")} · $freedTxt",
                        fontSize = 12.sp,
                        color = cs.primary,
                    )
                } else {
                    Text(
                        L10n.t(
                            "Cierra procesos en segundo plano y libera memoria caché. Para forzar cierre de una app puntual, usa el ícono (i) en la pestaña Apps.",
                            "Closes cached background processes to free RAM. To force-stop a specific app, tap (i) in the Apps tab.",
                            "Encerra processos em segundo plano para liberar RAM. Para forçar parada de um app específico, toque em (i) na aba Apps.",
                        ),
                        fontSize = 11.sp,
                        color = cs.onSurfaceVariant,
                    )
                }
            }
        }

        OutlinedButton(
            onClick = {
                val txt = buildString {
                    appendLine("=== REPORTE DE HARDWARE — WEIGHT ANDROID ===")
                    appendLine("Dispositivo: ${report.manufacturer} ${report.model}")
                    appendLine("Android: ${report.androidVersion} (API ${report.sdkInt}) · Parche ${report.securityPatch}")
                    appendLine("CPU: ${report.cpuCores} núcleos (${report.cpuAbis})")
                    appendLine("Pantalla: ${report.screenResolution} @ ${report.refreshRateHz} Hz (${report.screenDpi} dpi)")
                    appendLine("RAM: ${formatBytes(report.usedRamBytes)} / ${formatBytes(report.totalRamBytes)} (${formatBytes(report.freeRamBytes)} libres)")
                    appendLine("Almacenamiento: ${formatBytes(report.usedStorageBytes)} / ${formatBytes(report.totalStorageBytes)} (${formatBytes(report.freeStorageBytes)} libres)")
                    appendLine("Batería: ${report.batteryPercent}% (${report.batteryStatus}) · Salud: ${report.batteryHealth} · ${String.format("%.1f °C", report.batteryTempC)}")
                }
                shareTextReport(context, "Reporte de Hardware — Weight", txt)
            },
            shape = RoundedCornerShape(8.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Icon(Icons.Outlined.Share, contentDescription = null, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(8.dp))
            Text(L10n.t("Compartir / Exportar reporte de hardware", "Share / Export hardware report", "Compartilhar / Exportar relatório de hardware"), fontSize = 12.sp)
        }

        if (isWideScreen) {
            cards.chunked(2).forEach { rowCards ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    rowCards.forEach { card -> card(Modifier.weight(1f)) }
                    if (rowCards.size == 1) Spacer(Modifier.weight(1f))
                }
            }
        } else {
            cards.forEach { card -> card(Modifier.fillMaxWidth()) }
        }

        // Weight App Version / Pro Card (Play Store) or GitHub Self-Updater Card
        Surface(
            modifier = Modifier.fillMaxWidth(),
            color = cs.surface,
            border = BorderStroke(1.dp, cs.outline),
            shape = RoundedCornerShape(10.dp),
        ) {
            if (isPlayStore) {
                Row(
                    modifier = Modifier.padding(16.dp).fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text("WEIGHT · v${AppUpdater.CURRENT_VERSION}", fontSize = 11.sp, color = cs.onSurfaceVariant, letterSpacing = 0.6.sp)
                        Text(
                            if (BillingManager.BETA_UNLOCK_ALL) L10n.t("Edición Beta · Todo desbloqueado", "Beta Edition · All features unlocked", "Edição Beta · Tudo desbloqueado")
                            else if (isPro) L10n.t("Weight Pro activo", "Weight Pro active", "Weight Pro ativo")
                            else L10n.t("Versión gratuita", "Free edition", "Versão gratuita"),
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            if (BillingManager.BETA_UNLOCK_ALL) L10n.t("Gracias por probar Weight. Todas las funciones están activas gratis durante la beta.", "Thanks for testing Weight. All features are free during beta.", "Obrigado por testar o Weight. Todos os recursos estão liberados na beta.")
                            else if (isPro) L10n.t("Todas las herramientas desbloqueadas de por vida.", "All tools unlocked for life.", "Todas as ferramentas desbloqueadas para sempre.")
                            else L10n.t(
                                "Desbloquea Mapa Treemap y limpieza en 1 toque de repetidos ($proPriceLabel).",
                                "Unlock Treemap & one-tap duplicate cleanup ($proPriceLabel).",
                                "Desbloqueie Mapa Treemap e limpeza em 1 toque de duplicados ($proPriceLabel).",
                            ),
                            fontSize = 12.sp,
                            color = cs.onSurfaceVariant,
                        )
                    }
                    if (!BillingManager.BETA_UNLOCK_ALL && !isPro) {
                        Column(
                            horizontalAlignment = Alignment.End,
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Button(onClick = onRequestPro, shape = RoundedCornerShape(8.dp)) {
                                Text(L10n.t("Ir a Pro", "Go Pro", "Ir para Pro"), fontSize = 12.sp)
                            }
                            TextButton(onClick = onRestorePro) {
                                Text(L10n.t("Restaurar", "Restore", "Restaurar"), fontSize = 11.sp)
                            }
                        }
                    }
                }
            } else {
                Row(
                    modifier = Modifier.padding(16.dp).fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text("WEIGHT PARA ANDROID", fontSize = 11.sp, color = cs.onSurfaceVariant, letterSpacing = 0.6.sp)
                        Text("Versión actual v${AppUpdater.CURRENT_VERSION}", fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                        val statusText = when {
                            updatingApk -> "Descargando actualización... $updateProgress%"
                            checkingUpdate -> "Buscando actualizaciones en GitHub..."
                            appUpdate?.updateAvailable == true -> "Nueva versión v${appUpdate.latestVersion} lista para instalar"
                            appUpdate != null -> "Estás en la última versión disponible"
                            else -> "Pulsa para comprobar si hay una nueva versión"
                        }
                        Text(statusText, fontSize = 12.sp, color = cs.onSurfaceVariant)
                    }
                    if (appUpdate?.updateAvailable == true) {
                        Button(
                            onClick = onInstallUpdate,
                            enabled = !updatingApk,
                            shape = RoundedCornerShape(8.dp),
                        ) {
                            Text(if (updatingApk) "$updateProgress%" else "Actualizar", fontSize = 12.sp)
                        }
                    } else {
                        OutlinedButton(
                            onClick = onCheckUpdate,
                            enabled = !checkingUpdate,
                            shape = RoundedCornerShape(8.dp),
                        ) {
                            Text(if (checkingUpdate) "Buscando..." else "Buscar actualización", fontSize = 12.sp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun HwCard(modifier: Modifier, label: String, value: String, meta: String) {
    val cs = MaterialTheme.colorScheme
    Surface(
        modifier = modifier,
        color = cs.surface,
        border = BorderStroke(1.dp, cs.outline),
        shape = RoundedCornerShape(10.dp),
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(label, fontSize = 11.sp, color = cs.onSurfaceVariant, letterSpacing = 0.6.sp)
            Text(value, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            Text(meta, fontSize = 12.sp, color = cs.onSurfaceVariant)
        }
    }
}

@Composable
private fun HwProgressCard(modifier: Modifier, label: String, value: String, meta: String, progress: Float) {
    val cs = MaterialTheme.colorScheme
    Surface(
        modifier = modifier,
        color = cs.surface,
        border = BorderStroke(1.dp, cs.outline),
        shape = RoundedCornerShape(10.dp),
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(label, fontSize = 11.sp, color = cs.onSurfaceVariant, letterSpacing = 0.6.sp)
            Text(value, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, fontFamily = FontFamily.Monospace)
            LinearProgressIndicator(
                progress = { progress },
                modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(99.dp)),
                color = cs.primary,
                trackColor = cs.surfaceVariant,
            )
            Text(meta, fontSize = 12.sp, color = cs.onSurfaceVariant)
        }
    }
}
