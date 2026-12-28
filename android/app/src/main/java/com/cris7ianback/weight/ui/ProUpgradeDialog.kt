package com.cris7ianback.weight.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.WorkspacePremium
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cris7ianback.weight.core.L10n

@Composable
fun ProUpgradeDialog(
    priceLabel: String,
    statusMessage: String,
    onPurchase: () -> Unit,
    onRestore: () -> Unit,
    onDismiss: () -> Unit,
) {
    val cs = MaterialTheme.colorScheme
    val features = listOf(
        L10n.t(
            "Mapa visual interactivo (Treemap) del almacenamiento",
            "Interactive visual storage map (Treemap)",
            "Mapa visual interativo (Treemap) do armazenamento",
        ),
        L10n.t(
            "Limpieza en 1 toque de repetidos (Conservar 1 de c/u)",
            "One-tap duplicate cleanup (Keep 1 of each)",
            "Limpeza em 1 toque de duplicados (Manter 1 de cada)",
        ),
        L10n.t(
            "Apoyas el desarrollo independiente de Weight",
            "Support independent development of Weight",
            "Apoie o desenvolvimento independente do Weight",
        ),
        L10n.t(
            "Pago único de por vida · Sin suscripciones ni anuncios",
            "One-time lifetime unlock · No subscriptions or ads",
            "Pagamento único vitalício · Sem assinaturas nem anúncios",
        ),
    )

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = cs.surface,
        shape = RoundedCornerShape(14.dp),
        title = {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(Icons.Outlined.WorkspacePremium, contentDescription = null, modifier = Modifier.size(22.dp))
                Column {
                    Text("Weight Pro", fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                    Text("${L10n.t("Desbloqueo permanente", "Lifetime unlock", "Desbloqueio vitalício")} · $priceLabel", fontSize = 11.sp, color = cs.onSurfaceVariant)
                }
            }
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                features.forEach { feat ->
                    Row(
                        verticalAlignment = Alignment.Top,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Icon(
                            Icons.Outlined.Check,
                            contentDescription = null,
                            tint = cs.primary,
                            modifier = Modifier.size(16.dp).padding(top = 2.dp),
                        )
                        Text(feat, fontSize = 13.sp, color = cs.onSurface)
                    }
                }
                if (statusMessage.isNotBlank()) {
                    Surface(
                        color = cs.background,
                        border = BorderStroke(1.dp, cs.outline),
                        shape = RoundedCornerShape(8.dp),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(
                            statusMessage,
                            fontSize = 11.sp,
                            color = cs.onSurfaceVariant,
                            modifier = Modifier.padding(10.dp),
                        )
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = onPurchase,
                shape = RoundedCornerShape(8.dp),
            ) {
                Text("${L10n.t("Desbloquear", "Unlock", "Desbloquear")} ($priceLabel)", fontSize = 12.sp)
            }
        },
        dismissButton = {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                TextButton(onClick = onRestore) {
                    Text(L10n.t("Restaurar", "Restore", "Restaurar"), fontSize = 12.sp)
                }
                TextButton(onClick = onDismiss) {
                    Text(L10n.t("Cerrar", "Close", "Fechar"), fontSize = 12.sp)
                }
            }
        },
    )
}
