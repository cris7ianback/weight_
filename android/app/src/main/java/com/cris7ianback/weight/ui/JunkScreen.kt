package com.cris7ianback.weight.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cris7ianback.weight.core.*

@Composable
fun JunkScreen(
    scanResult: ScanResult?,
    junkScanning: Boolean,
    junkReport: AndroidJunkReport?,
    onScanJunk: () -> Unit,
    onCleanPaths: (List<String>) -> Unit,
) {
    val cs = MaterialTheme.colorScheme
    val context = LocalContext.current
    val safePaths = remember(junkReport) {
        junkReport?.categories
            ?.filter { it.isSafe }
            ?.flatMap { it.items }
            ?.map { it.path }
            ?.toSet()
            ?: emptySet()
    }
    var selected by remember(junkReport) { mutableStateOf(safePaths) }
    var expanded by remember(junkReport) {
        mutableStateOf(
            setOfNotNull(
                junkReport?.categories?.firstOrNull { it.isSafe }?.id
                    ?: junkReport?.categories?.firstOrNull()?.id
            )
        )
    }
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

    if (junkScanning) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                CircularProgressIndicator(modifier = Modifier.size(26.dp), strokeWidth = 2.5.dp)
                Text(
                    L10n.t(
                        "Buscando basura, APKs, miniaturas y medios...",
                        "Scanning for junk, APKs, thumbnails and media...",
                        "Buscando lixo, APKs, miniaturas e mídias...",
                    ),
                    fontSize = 13.sp,
                    color = cs.onSurfaceVariant,
                )
            }
        }
        return
    }

    if (junkReport == null) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Button(onClick = onScanJunk, shape = RoundedCornerShape(8.dp)) {
                Text(L10n.t("Analizar basura", "Scan junk", "Analisar lixo"))
            }
        }
        return
    }

    if (junkReport.categories.isEmpty()) {
        Box(modifier = Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
            Text(
                L10n.t(
                    "Tu teléfono está muy limpio. Sin basura significativa.",
                    "Your phone is super clean. No significant junk found.",
                    "Seu celular está bem limpo. Nenhum lixo significativo encontrado.",
                ),
                color = cs.onSurfaceVariant,
                fontSize = 14.sp,
            )
        }
        return
    }

    val selectedBytes = remember(junkReport, selected) {
        junkReport.categories.flatMap { it.items }.filter { it.path in selected }.sumOf { it.size }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Surface(
            color = cs.surface,
            border = BorderStroke(1.dp, cs.outline),
            shape = RoundedCornerShape(10.dp),
            modifier = Modifier.fillMaxWidth().padding(16.dp),
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(L10n.t("Espacio recuperable", "Reclaimable space", "Espaço recuperável"), fontSize = 11.sp, color = cs.onSurfaceVariant)
                Text(
                    formatBytes(junkReport.totalSize),
                    fontSize = 22.sp,
                    fontWeight = FontWeight.SemiBold,
                    fontFamily = FontFamily.Monospace,
                )
                Text(
                    "${junkReport.totalItems} ${L10n.t("elementos", "items", "itens")} · ${selected.size} ${L10n.t("seleccionados", "selected", "selecionados")} (${formatBytes(selectedBytes)})",
                    fontSize = 12.sp,
                    color = cs.onSurfaceVariant,
                )
                val onlySafeSelected = safePaths.isNotEmpty() && selected == safePaths
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    OutlinedButton(
                        onClick = {
                            selected = safePaths
                            expanded = junkReport.categories.filter { it.isSafe }.map { it.id }.toSet()
                        },
                        enabled = safePaths.isNotEmpty(),
                        shape = RoundedCornerShape(8.dp),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                    ) {
                        val safeLbl = L10n.t("Solo seguros", "Safe only", "Só seguros")
                        Text(if (onlySafeSelected) "✓ $safeLbl" else safeLbl, fontSize = 12.sp)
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
                        Text("${L10n.t("Limpiar", "Clean", "Limpar")} (${formatBytes(selectedBytes)})", fontSize = 12.sp)
                    }
                }
            }
        }

        LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
            items(junkReport.categories, key = { it.id }) { cat ->
                val isExp = cat.id in expanded
                val allChecked = cat.items.all { it.path in selected }
                Column(modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                expanded = if (isExp) expanded - cat.id else expanded + cat.id
                            }
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Checkbox(
                            checked = allChecked,
                            onCheckedChange = { checked ->
                                val paths = cat.items.map { it.path }.toSet()
                                selected = if (checked) selected + paths else selected - paths
                            },
                        )
                        Column(modifier = Modifier.weight(1f)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Text(cat.name, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Surface(
                                    shape = RoundedCornerShape(99.dp),
                                    border = BorderStroke(1.dp, if (cat.isSafe) cs.outline else Color(0xFFD4A359)),
                                    color = Color.Transparent,
                                ) {
                                    Text(
                                        if (cat.isSafe) L10n.t("Seguro", "Safe", "Seguro") else L10n.t("Revisar", "Review", "Revisar"),
                                        fontSize = 10.sp,
                                        color = if (cat.isSafe) cs.onSurfaceVariant else Color(0xFFD4A359),
                                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.dp),
                                    )
                                }
                            }
                            Text(cat.description, fontSize = 11.sp, color = cs.onSurfaceVariant, maxLines = 2)
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            Text(formatBytes(cat.totalSize), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, fontFamily = FontFamily.Monospace)
                            Icon(
                                if (isExp) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore,
                                contentDescription = null,
                                tint = cs.onSurfaceVariant,
                                modifier = Modifier.size(18.dp),
                            )
                        }
                    }

                    if (isExp) {
                        cat.items.take(60).forEach { it ->
                            val checked = it.path in selected
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(start = 36.dp, end = 16.dp, top = 2.dp, bottom = 2.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Checkbox(
                                    checked = checked,
                                    onCheckedChange = { c ->
                                        selected = if (c) selected + it.path else selected - it.path
                                    },
                                )
                                Column(
                                    modifier = Modifier
                                        .weight(1f)
                                        .clickable(enabled = !it.isDir) { openFileWithSystem(context, it.path) },
                                ) {
                                    Text(it.name, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(it.reason, fontSize = 11.sp, color = cs.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                                Text(
                                    if (it.size > 0) formatBytes(it.size) else L10n.t("Vacía", "Empty", "Vazia"),
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace,
                                    color = cs.onSurfaceVariant,
                                )
                            }
                        }
                    }
                    HorizontalDivider(color = cs.outline)
                }
            }
        }
    }

    if (showConfirm) {
        AlertDialog(
            onDismissRequest = { showConfirm = false },
            title = { Text(L10n.t("Confirmar limpieza", "Confirm cleanup", "Confirmar limpeza")) },
            text = {
                Text(
                    L10n.t(
                        "Se eliminarán ${selected.size} elementos (${formatBytes(selectedBytes)}) permanentemente.",
                        "${selected.size} items (${formatBytes(selectedBytes)}) will be permanently deleted.",
                        "${selected.size} itens (${formatBytes(selectedBytes)}) serão excluídos permanentemente.",
                    )
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        onCleanPaths(selected.toList())
                        selected = emptySet()
                        showConfirm = false
                    },
                ) {
                    Text(L10n.t("Limpiar", "Clean", "Limpar"), color = cs.error)
                }
            },
            dismissButton = {
                TextButton(onClick = { showConfirm = false }) { Text(L10n.t("Cancelar", "Cancel", "Cancelar")) }
            },
        )
    }
}
