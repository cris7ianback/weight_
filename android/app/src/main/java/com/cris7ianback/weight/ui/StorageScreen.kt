package com.cris7ianback.weight.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Folder
import androidx.compose.material.icons.outlined.FolderOpen
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cris7ianback.weight.core.*

enum class DiskViewMode(val label: String) {
    BROWSE("Carpetas"),
    TREEMAP("Mapa"),
    TOP100("Top 100"),
    OLD("Olvidados"),
    EMPTY("Vacías"),
}

private data class TmRect(val item: ItemView, val x: Float, val y: Float, val w: Float, val h: Float)

private fun layoutTreemap(items: List<ItemView>, x: Float = 0f, y: Float = 0f, w: Float = 1f, h: Float = 1f): List<TmRect> {
    if (items.isEmpty()) return emptyList()
    if (items.size == 1) return listOf(TmRect(items.first(), x, y, w, h))
    val total = items.sumOf { it.size.coerceAtLeast(1L) }.toFloat()
    var acc = 0f
    var split = 1
    val half = total / 2f
    for (i in 0 until items.size - 1) {
        acc += items[i].size.coerceAtLeast(1L).toFloat()
        split = i + 1
        if (acc >= half) break
    }
    val ratio = (acc / total).coerceIn(0.05f, 0.95f)
    val first = items.subList(0, split)
    val second = items.subList(split, items.size)
    return if (w >= h) {
        val w1 = w * ratio
        layoutTreemap(first, x, y, w1, h) + layoutTreemap(second, x + w1, y, w - w1, h)
    } else {
        val h1 = h * ratio
        layoutTreemap(first, x, y, w, h1) + layoutTreemap(second, x, y + h1, w, h - h1)
    }
}

@Composable
fun StorageScreen(
    hasPermission: Boolean,
    onRequestPermission: () -> Unit,
    scanning: Boolean,
    progress: ScanProgress?,
    scanResult: ScanResult?,
    previousSnapshot: Map<String, Long>,
    currentPath: String,
    storageTotals: Triple<Long, Long, Long>,
    isPro: Boolean,
    onRequestPro: () -> Unit,
    onStartScan: () -> Unit,
    onNavigateFolder: (String) -> Unit,
    onDeleteItems: (List<String>) -> Unit,
) {
    val cs = MaterialTheme.colorScheme
    val context = LocalContext.current
    var mode by remember { mutableStateOf(DiskViewMode.BROWSE) }
    var searchQuery by remember { mutableStateOf("") }
    var pendingDelete by remember { mutableStateOf<ItemView?>(null) }

    if (!hasPermission) {
        Box(
            modifier = Modifier.fillMaxSize().padding(24.dp),
            contentAlignment = Alignment.Center,
        ) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = cs.surface,
                border = BorderStroke(1.dp, cs.outline),
                modifier = Modifier.widthIn(max = 420.dp),
            ) {
                Column(
                    modifier = Modifier.padding(22.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Icon(Icons.Outlined.FolderOpen, contentDescription = null, modifier = Modifier.size(28.dp))
                    Text("Permiso de almacenamiento", fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                    Text(
                        "Weight necesita acceso a todos los archivos para calcular qué carpetas y archivos ocupan más espacio en tu dispositivo.",
                        fontSize = 13.sp,
                        color = cs.onSurfaceVariant,
                    )
                    Button(
                        onClick = onRequestPermission,
                        shape = RoundedCornerShape(8.dp),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text("Conceder permiso")
                    }
                }
            }
        }
        return
    }

    val (totalSt, usedSt, freeSt) = storageTotals
    val usedRatio = if (totalSt > 0) (usedSt.toFloat() / totalSt.toFloat()).coerceIn(0f, 1f) else 0f

    val displayItems = remember(scanResult, currentPath, mode, searchQuery) {
        if (scanResult == null) {
            emptyList()
        } else {
            val q = searchQuery.trim()
            if (q.isNotEmpty() && (q.startsWith("*.") || mode == DiskViewMode.BROWSE)) {
                if (q.startsWith("*.")) {
                    scanResult.searchGlobal(q, 200)
                } else {
                    val (_, list) = scanResult.buildFolderView(currentPath)
                    list.filter { it.name.contains(q, ignoreCase = true) }
                }
            } else {
                when (mode) {
                    DiskViewMode.BROWSE, DiskViewMode.TREEMAP -> scanResult.buildFolderView(currentPath).second
                    DiskViewMode.TOP100 -> scanResult.getLargestFiles(100)
                    DiskViewMode.OLD -> scanResult.getOldLargeFiles(5L * 1024 * 1024, 180, 100)
                    DiskViewMode.EMPTY -> scanResult.getEmptyDirs(200)
                }.let { list ->
                    if (q.isEmpty()) list
                    else list.filter { it.name.contains(q, ignoreCase = true) || it.path.contains(q, ignoreCase = true) }
                }
            }
        }
    }

    val categories = remember(scanResult) { scanResult?.getCategoryBreakdown().orEmpty() }
    val breadcrumbs = remember(scanResult, currentPath) { scanResult?.getBreadcrumbs(currentPath).orEmpty() }
    val currentNode = scanResult?.index?.get(currentPath) ?: scanResult?.root

    Column(modifier = Modifier.fillMaxSize()) {
        // Storage overview card
        Surface(
            color = cs.surface,
            border = BorderStroke(1.dp, cs.outline),
            shape = RoundedCornerShape(10.dp),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column {
                        Text("Almacenamiento interno", fontSize = 12.sp, color = cs.onSurfaceVariant)
                        Text(
                            "${formatBytes(usedSt)} / ${formatBytes(totalSt)}",
                            fontSize = 17.sp,
                            fontWeight = FontWeight.SemiBold,
                            fontFamily = FontFamily.Monospace,
                        )
                    }
                    Text(
                        "${formatBytes(freeSt)} libres",
                        fontSize = 12.sp,
                        color = cs.onSurfaceVariant,
                        fontFamily = FontFamily.Monospace,
                    )
                }
                LinearProgressIndicator(
                    progress = { usedRatio },
                    modifier = Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(99.dp)),
                    color = cs.primary,
                    trackColor = cs.surfaceVariant,
                )
                if (categories.isNotEmpty()) {
                    Row(
                        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        categories.take(6).forEach { cat ->
                            Surface(
                                color = cs.background,
                                shape = RoundedCornerShape(6.dp),
                                border = BorderStroke(1.dp, cs.outline),
                            ) {
                                Text(
                                    "${cat.name} · ${formatBytes(cat.size)}",
                                    fontSize = 11.sp,
                                    color = cs.onSurfaceVariant,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                )
                            }
                        }
                    }
                }
            }
        }

        if (scanning) {
            Surface(
                color = cs.surface,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                shape = RoundedCornerShape(8.dp),
                border = BorderStroke(1.dp, cs.outline),
            ) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                        Text(
                            progress?.let { "${formatBytes(it.scannedBytes)} · ${formatNumber(it.scannedDirs)} carpetas" }
                                ?: "Escaneando almacenamiento...",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                    progress?.currentPath?.let { p ->
                        Text(
                            p,
                            fontSize = 11.sp,
                            color = cs.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            fontFamily = FontFamily.Monospace,
                        )
                    }
                }
            }
        }

        if (scanResult == null && !scanning) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Analiza el espacio de tu teléfono", fontSize = 15.sp, fontWeight = FontWeight.Medium)
                    Button(onClick = onStartScan, shape = RoundedCornerShape(8.dp)) {
                        Text("Escanear ahora")
                    }
                }
            }
            return
        }

        // Mode chips & Search bar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            DiskViewMode.entries.forEach { m ->
                val locked = m == DiskViewMode.TREEMAP && !isPro
                FilterChip(
                    selected = mode == m,
                    onClick = {
                        if (locked) onRequestPro() else mode = m
                    },
                    label = { Text(if (locked) "${m.label} · Pro" else m.label, fontSize = 12.sp) },
                )
            }
        }

        OutlinedTextField(
            value = searchQuery,
            onValueChange = { searchQuery = it },
            placeholder = { Text("Filtrar o buscar (*.mp4, *.apk)...", fontSize = 13.sp) },
            leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null, modifier = Modifier.size(18.dp)) },
            singleLine = true,
            shape = RoundedCornerShape(8.dp),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
        )

        // Breadcrumbs bar (in browse & treemap modes)
        if ((mode == DiskViewMode.BROWSE || mode == DiskViewMode.TREEMAP) && breadcrumbs.isNotEmpty()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (currentNode?.parent != null) {
                    IconButton(
                        onClick = { onNavigateFolder(currentNode.parent.path) },
                        modifier = Modifier.size(34.dp),
                    ) {
                        Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Subir", modifier = Modifier.size(18.dp))
                    }
                }
                Row(
                    modifier = Modifier.weight(1f).horizontalScroll(rememberScrollState()),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    breadcrumbs.forEachIndexed { idx, (label, path) ->
                        if (idx > 0) Text(" / ", fontSize = 12.sp, color = cs.onSurfaceVariant)
                        Text(
                            label,
                            fontSize = 12.sp,
                            fontWeight = if (idx == breadcrumbs.lastIndex) FontWeight.SemiBold else FontWeight.Normal,
                            color = if (idx == breadcrumbs.lastIndex) cs.onBackground else cs.onSurfaceVariant,
                            modifier = Modifier
                                .clip(RoundedCornerShape(4.dp))
                                .clickable { onNavigateFolder(path) }
                                .padding(horizontal = 4.dp, vertical = 4.dp),
                        )
                    }
                }
            }
        }

        HorizontalDivider(color = cs.outline)

        // Main list or Interactive Treemap
        if (mode == DiskViewMode.TREEMAP && !searchQuery.trim().startsWith("*.")) {
            val tmItems = remember(displayItems) { displayItems.filter { it.size > 0L }.take(28) }
            val rects = remember(tmItems) { layoutTreemap(tmItems) }
            val shades = listOf(
                cs.surfaceVariant,
                cs.surface,
                cs.surfaceVariant.copy(alpha = 0.72f),
                cs.surface.copy(alpha = 0.85f),
            )
            if (rects.isEmpty()) {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text("Carpeta vacía", color = cs.onSurfaceVariant, fontSize = 13.sp)
                }
            } else {
                BoxWithConstraints(
                    modifier = Modifier.fillMaxSize().padding(12.dp).clip(RoundedCornerShape(8.dp)),
                ) {
                    val totalW = maxWidth
                    val totalH = maxHeight
                    rects.forEachIndexed { idx, r ->
                        val boxW = totalW * r.w
                        val boxH = totalH * r.h
                        val it = r.item
                        Box(
                            modifier = Modifier
                                .offset(x = totalW * r.x, y = totalH * r.y)
                                .size(width = boxW, height = boxH)
                                .background(shades[idx % shades.size])
                                .border(1.dp, cs.background)
                                .clickable(enabled = it.isDir) { onNavigateFolder(it.path) }
                                .padding(6.dp),
                        ) {
                            if (boxW > 56.dp && boxH > 32.dp) {
                                Column {
                                    Text(
                                        it.name,
                                        fontSize = 11.sp,
                                        fontWeight = if (it.isDir) FontWeight.SemiBold else FontWeight.Normal,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    if (boxH > 46.dp) {
                                        Text(
                                            formatBytes(it.size),
                                            fontSize = 10.sp,
                                            color = cs.onSurfaceVariant,
                                            fontFamily = FontFamily.Monospace,
                                            maxLines = 1,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } else if (displayItems.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("Sin resultados", color = cs.onSurfaceVariant, fontSize = 13.sp)
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = 24.dp),
            ) {
                items(displayItems, key = { it.path }) { item ->
                    val canDrill = item.isDir && mode == DiskViewMode.BROWSE && !searchQuery.trim().startsWith("*.")
                    val prevSz = if (item.isDir) previousSnapshot[item.path] else null
                    val delta = if (prevSz != null) item.size - prevSz else 0L
                    val showDelta = prevSz != null && kotlin.math.abs(delta) >= 5L * 1024 * 1024
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                if (canDrill) onNavigateFolder(item.path)
                                else if (!item.isDir) openFileWithSystem(context, item.path)
                            }
                            .padding(horizontal = 16.dp, vertical = 10.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Icon(
                                imageVector = if (item.isDir) Icons.Outlined.Folder else Icons.Outlined.Description,
                                contentDescription = null,
                                tint = if (item.isDir) cs.primary else cs.onSurfaceVariant,
                                modifier = Modifier.size(20.dp),
                            )
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    item.name,
                                    fontSize = 13.sp,
                                    fontWeight = if (item.isDir) FontWeight.Medium else FontWeight.Normal,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                val sub = when {
                                    mode != DiskViewMode.BROWSE || searchQuery.trim().startsWith("*.") ->
                                        item.parentDir.removePrefix("/storage/emulated/0").ifEmpty { "/" }
                                    item.isDir -> "${formatNumber(item.fileCount)} arch · ${formatNumber(item.dirCount)} carp"
                                    else -> formatDate(item.lastModified)
                                }
                                Text(
                                    sub,
                                    fontSize = 11.sp,
                                    color = cs.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            Column(horizontalAlignment = Alignment.End) {
                                Text(
                                    formatBytes(item.size),
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    fontFamily = FontFamily.Monospace,
                                )
                                if (showDelta) {
                                    Text(
                                        (if (delta > 0) "+" else "-") + formatBytes(kotlin.math.abs(delta)),
                                        fontSize = 10.sp,
                                        fontFamily = FontFamily.Monospace,
                                        color = if (delta > 0) Color(0xFFD4A359) else cs.onSurfaceVariant,
                                    )
                                } else {
                                    Text(
                                        String.format("%.1f%%", item.percent),
                                        fontSize = 10.sp,
                                        color = cs.onSurfaceVariant,
                                    )
                                }
                            }
                            IconButton(
                                onClick = { pendingDelete = item },
                                modifier = Modifier.size(32.dp),
                            ) {
                                Icon(
                                    Icons.Outlined.DeleteOutline,
                                    contentDescription = "Eliminar",
                                    tint = cs.onSurfaceVariant,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                        }
                        Spacer(Modifier.height(6.dp))
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(3.dp)
                                .clip(RoundedCornerShape(99.dp))
                                .background(cs.surfaceVariant),
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth((item.percent / 100f).coerceIn(0.01f, 1f))
                                    .fillMaxHeight()
                                    .background(cs.primary.copy(alpha = if (item.percent >= 40f) 0.9f else 0.45f)),
                            )
                        }
                    }
                    HorizontalDivider(color = cs.outline.copy(alpha = 0.5f))
                }
            }
        }
    }

    pendingDelete?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingDelete = null },
            title = { Text("Eliminar elemento") },
            text = {
                Text("¿Seguro que deseas eliminar \"${target.name}\" (${formatBytes(target.size)}) permanentemente?")
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        onDeleteItems(listOf(target.path))
                        pendingDelete = null
                    },
                ) {
                    Text("Eliminar", color = cs.error)
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDelete = null }) { Text("Cancelar") }
            },
        )
    }
}
