package com.cris7ianback.weight

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.cris7ianback.weight.core.*
import com.cris7ianback.weight.ui.*
import kotlinx.coroutines.launch

enum class WeightTab(val es: String, val en: String, val pt: String, val icon: ImageVector) {
    STORAGE("Espacio", "Storage", "Espaço", Icons.Outlined.Storage),
    JUNK("Basura", "Junk", "Lixo", Icons.Outlined.DeleteSweep),
    DUPLICATES("Repetidos", "Duplicates", "Duplicados", Icons.Outlined.FileCopy),
    APPS("Apps", "Apps", "Apps", Icons.Outlined.Apps),
    HARDWARE("Hardware", "Hardware", "Hardware", Icons.Outlined.Memory),
    ;

    val label: String get() = L10n.t(es, en, pt)
}

class MainActivity : ComponentActivity() {
    private lateinit var billingManager: BillingManager

    private val legacyPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { /* re-checked on resume */ }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        billingManager = BillingManager(this)
        enableEdgeToEdge()
        setContent {
            WeightApp(
                billingManager = billingManager,
                requestStoragePermission = { requestAllFilesPermission() },
                checkStoragePermission = { hasAllFilesPermission() },
            )
        }
    }

    override fun onDestroy() {
        billingManager.destroy()
        super.onDestroy()
    }

    private fun hasAllFilesPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Environment.isExternalStorageManager()
        } else {
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.READ_EXTERNAL_STORAGE,
            ) == PackageManager.PERMISSION_GRANTED
        }
    }

    private fun requestAllFilesPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                val intent = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION).apply {
                    data = Uri.parse("package:$packageName")
                }
                startActivity(intent)
            } catch (_: Exception) {
                startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
            }
        } else {
            legacyPermLauncher.launch(
                arrayOf(
                    Manifest.permission.READ_EXTERNAL_STORAGE,
                    Manifest.permission.WRITE_EXTERNAL_STORAGE,
                )
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WeightApp(
    billingManager: BillingManager,
    requestStoragePermission: () -> Unit,
    checkStoragePermission: () -> Boolean,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val lifecycleOwner = LocalLifecycleOwner.current

    val isPro by billingManager.isPro.collectAsState()
    val proPriceLabel by billingManager.priceLabel.collectAsState()
    val billingStatus by billingManager.statusMessage.collectAsState()
    var showProDialog by remember { mutableStateOf(false) }

    LaunchedEffect(isPro) {
        if (isPro) showProDialog = false
    }

    var darkTheme by remember { mutableStateOf(true) }
    var activeTab by remember { mutableStateOf(WeightTab.STORAGE) }
    var hasPerm by remember { mutableStateOf(checkStoragePermission()) }

    // Storage state
    var storageTotals by remember { mutableStateOf(DeviceInspector.getStorageStats()) }
    var scanning by remember { mutableStateOf(false) }
    var scanProgress by remember { mutableStateOf<ScanProgress?>(null) }
    var scanResult by remember { mutableStateOf<ScanResult?>(null) }
    var prevSnapshot by remember { mutableStateOf(SnapshotStore.loadPrevious(context)) }
    var currentPath by remember { mutableStateOf(Environment.getExternalStorageDirectory().absolutePath) }

    // Junk state
    var junkScanning by remember { mutableStateOf(false) }
    var junkReport by remember { mutableStateOf<AndroidJunkReport?>(null) }

    // Duplicates state
    var dupScanning by remember { mutableStateOf(false) }
    var dupResult by remember { mutableStateOf<DuplicateScanResult?>(null) }

    // Update checker & in-app downloader state
    var appUpdate by remember { mutableStateOf<AndroidAppUpdate?>(null) }
    var checkingUpdate by remember { mutableStateOf(false) }
    var updateDismissed by remember { mutableStateOf(false) }
    var updatingApk by remember { mutableStateOf(false) }
    var updateProgress by remember { mutableStateOf(0) }
    var updateStatusMsg by remember { mutableStateOf("") }

    fun checkUpdateNow() {
        if (checkingUpdate) return
        scope.launch {
            checkingUpdate = true
            try {
                val upd = AppUpdater.checkForUpdate()
                appUpdate = upd
                if (upd.updateAvailable) updateDismissed = false
            } finally {
                checkingUpdate = false
            }
        }
    }

    fun triggerInAppUpdate() {
        val upd = appUpdate ?: return
        if (updatingApk || upd.downloadUrl.isEmpty()) return
        if (!AppUpdater.canInstallPackages(context)) {
            updateStatusMsg = L10n.t(
                "Habilita 'Instalar apps desconocidas' para Weight y vuelve a pulsar Actualizar.",
                "Enable 'Install unknown apps' for Weight and tap Update again.",
                "Ative 'Instalar apps desconhecidos' para o Weight e toque em Atualizar novamente.",
            )
            AppUpdater.openInstallUnknownAppsSettings(context)
            return
        }
        scope.launch {
            updatingApk = true
            updateProgress = 0
            updateStatusMsg = ""
            try {
                val apkFile = AppUpdater.downloadApk(context, upd.downloadUrl) { pct ->
                    updateProgress = pct
                }
                AppUpdater.launchApkInstaller(context, apkFile)
            } catch (e: Exception) {
                updateStatusMsg = L10n.t(
                    "No se pudo descargar: ${e.message ?: "error de red"}",
                    "Download failed: ${e.message ?: "network error"}",
                    "Falha ao baixar: ${e.message ?: "erro de rede"}",
                )
            } finally {
                updatingApk = false
            }
        }
    }

    // Apps state
    var appsLoading by remember { mutableStateOf(false) }
    var appsList by remember { mutableStateOf<List<InstalledAppInfo>>(emptyList()) }

    // Hardware state
    var hwLoading by remember { mutableStateOf(false) }
    var hwReport by remember { mutableStateOf<DeviceHardwareReport?>(null) }

    fun startStorageScan() {
        if (scanning || !hasPerm) return
        scope.launch {
            scanning = true
            dupResult = null
            junkReport = null
            prevSnapshot = SnapshotStore.loadPrevious(context)
            storageTotals = DeviceInspector.getStorageStats()
            val root = Environment.getExternalStorageDirectory()
            currentPath = root.absolutePath
            try {
                val res = StorageScanner.scan(root) { p -> scanProgress = p }
                scanResult = res
                currentPath = res.root.path
                SnapshotStore.saveSnapshot(context, res)
            } finally {
                scanning = false
                scanProgress = null
            }
        }
    }

    fun startJunkScan() {
        val sr = scanResult ?: return
        if (junkScanning) return
        scope.launch {
            junkScanning = true
            try {
                junkReport = AndroidJunkScanner.scan(sr)
            } finally {
                junkScanning = false
            }
        }
    }

    fun startDupScan() {
        val sr = scanResult ?: return
        if (dupScanning) return
        scope.launch {
            dupScanning = true
            try {
                dupResult = DuplicateFinder.find(sr)
            } finally {
                dupScanning = false
            }
        }
    }

    fun loadApps() {
        if (appsLoading) return
        scope.launch {
            appsLoading = true
            try {
                appsList = DeviceInspector.getInstalledUserApps(context)
            } finally {
                appsLoading = false
            }
        }
    }

    fun loadHardware() {
        if (hwLoading) return
        scope.launch {
            hwLoading = true
            try {
                hwReport = DeviceInspector.getHardwareReport(context)
            } finally {
                hwLoading = false
            }
        }
    }

    // Re-check permission & refresh apps when returning from Android Settings / uninstall dialog
    DisposableEffect(lifecycleOwner) {
        val obs = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                val nowPerm = checkStoragePermission()
                val gained = !hasPerm && nowPerm
                hasPerm = nowPerm
                storageTotals = DeviceInspector.getStorageStats()
                if (gained && scanResult == null) startStorageScan()
                if (activeTab == WeightTab.APPS && appsList.isNotEmpty()) loadApps()
            }
        }
        lifecycleOwner.lifecycle.addObserver(obs)
        onDispose { lifecycleOwner.lifecycle.removeObserver(obs) }
    }

    // Auto-start scan when permission is already granted & check GitHub Releases quietly
    LaunchedEffect(hasPerm) {
        if (hasPerm && scanResult == null) startStorageScan()
    }
    LaunchedEffect(Unit) {
        if (!BuildConfig.IS_PLAY_STORE) {
            val upd = AppUpdater.checkForUpdate()
            if (upd.updateAvailable) appUpdate = upd
        }
    }

    // Auto-load tab data when switching tabs
    LaunchedEffect(activeTab) {
        when (activeTab) {
            WeightTab.JUNK -> if (scanResult != null && junkReport == null) startJunkScan()
            WeightTab.DUPLICATES -> if (scanResult != null && dupResult == null) startDupScan()
            WeightTab.APPS -> if (appsList.isEmpty()) loadApps()
            WeightTab.HARDWARE -> if (hwReport == null) loadHardware()
            WeightTab.STORAGE -> Unit
        }
    }

    WeightTheme(darkTheme = darkTheme) {
        BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
            val isWideScreen = maxWidth >= 600.dp

            Scaffold(
                containerColor = MaterialTheme.colorScheme.background,
                topBar = {
                    TopAppBar(
                        colors = TopAppBarDefaults.topAppBarColors(
                            containerColor = MaterialTheme.colorScheme.background,
                            titleContentColor = MaterialTheme.colorScheme.onBackground,
                        ),
                        title = {
                            Text(
                                text = "Weight · ${activeTab.label}",
                                fontSize = 16.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        },
                        actions = {
                            if (BuildConfig.IS_PLAY_STORE && !BillingManager.BETA_UNLOCK_ALL && !isPro) {
                                TextButton(
                                    onClick = {
                                        billingManager.clearStatus()
                                        showProDialog = true
                                    },
                                ) {
                                    Text("Pro", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                }
                            }
                            if (!BuildConfig.IS_PLAY_STORE) {
                                appUpdate?.let { upd ->
                                    if (upd.updateAvailable && updateDismissed) {
                                        TextButton(onClick = { updateDismissed = false }) {
                                            Text("v${upd.latestVersion}", fontSize = 12.sp)
                                        }
                                    }
                                }
                            }
                            IconButton(
                                onClick = {
                                    when (activeTab) {
                                        WeightTab.STORAGE -> startStorageScan()
                                        WeightTab.JUNK -> startJunkScan()
                                        WeightTab.DUPLICATES -> startDupScan()
                                        WeightTab.APPS -> loadApps()
                                        WeightTab.HARDWARE -> loadHardware()
                                    }
                                }
                            ) {
                                Icon(Icons.Outlined.Refresh, contentDescription = "Actualizar")
                            }
                            IconButton(onClick = { darkTheme = !darkTheme }) {
                                Icon(
                                    imageVector = if (darkTheme) Icons.Outlined.LightMode else Icons.Outlined.DarkMode,
                                    contentDescription = "Cambiar tema",
                                )
                            }
                        },
                    )
                },
                bottomBar = {
                    if (!isWideScreen) {
                        NavigationBar(containerColor = MaterialTheme.colorScheme.surface) {
                            WeightTab.entries.forEach { tab ->
                                NavigationBarItem(
                                    selected = activeTab == tab,
                                    onClick = { activeTab = tab },
                                    icon = { Icon(tab.icon, contentDescription = tab.label) },
                                    label = { Text(tab.label, fontSize = 11.sp) },
                                )
                            }
                        }
                    }
                },
            ) { innerPadding ->
                Row(modifier = Modifier.fillMaxSize().padding(innerPadding)) {
                    if (isWideScreen) {
                        NavigationRail(containerColor = MaterialTheme.colorScheme.surface) {
                            Spacer(Modifier.height(8.dp))
                            WeightTab.entries.forEach { tab ->
                                NavigationRailItem(
                                    selected = activeTab == tab,
                                    onClick = { activeTab = tab },
                                    icon = { Icon(tab.icon, contentDescription = tab.label) },
                                    label = { Text(tab.label, fontSize = 11.sp) },
                                )
                            }
                        }
                    }

                    Column(modifier = Modifier.weight(1f).fillMaxHeight()) {
                        val upd = appUpdate
                        if (!BuildConfig.IS_PLAY_STORE && upd != null && upd.updateAvailable && !updateDismissed) {
                            val cs = MaterialTheme.colorScheme
                            Surface(
                                color = cs.surface,
                                border = BorderStroke(1.dp, cs.outline),
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
                            ) {
                                Column(
                                    modifier = Modifier.padding(12.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                    ) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                "${L10n.t("Nueva versión disponible", "New version available", "Nova versão disponível")} · v${upd.latestVersion}",
                                                fontSize = 13.sp,
                                                fontWeight = FontWeight.SemiBold,
                                            )
                                            Text(
                                                if (updatingApk) "${L10n.t("Descargando APK...", "Downloading APK...", "Baixando APK...")} $updateProgress%"
                                                else if (updateStatusMsg.isNotEmpty()) updateStatusMsg
                                                else "${L10n.t("Tu versión actual es", "Current version:", "Versão atual:")} v${upd.currentVersion}",
                                                fontSize = 11.sp,
                                                color = cs.onSurfaceVariant,
                                            )
                                        }
                                        Row(
                                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            Button(
                                                onClick = { triggerInAppUpdate() },
                                                enabled = !updatingApk,
                                                shape = RoundedCornerShape(8.dp),
                                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                                            ) {
                                                Text(
                                                    if (updatingApk) "$updateProgress%" else L10n.t("Actualizar", "Update", "Atualizar"),
                                                    fontSize = 12.sp,
                                                )
                                            }
                                            if (!updatingApk) {
                                                IconButton(
                                                    onClick = { updateDismissed = true },
                                                    modifier = Modifier.size(30.dp),
                                                ) {
                                                    Icon(Icons.Outlined.Close, contentDescription = "Ocultar", modifier = Modifier.size(16.dp))
                                                }
                                            }
                                        }
                                    }
                                    if (updatingApk) {
                                        LinearProgressIndicator(
                                            progress = { (updateProgress / 100f).coerceIn(0f, 1f) },
                                            modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(99.dp)),
                                            color = cs.primary,
                                            trackColor = cs.surfaceVariant,
                                        )
                                    }
                                }
                            }
                        }

                        Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                            val openProDialog = {
                                billingManager.clearStatus()
                                showProDialog = true
                            }
                            when (activeTab) {
                            WeightTab.STORAGE -> StorageScreen(
                                hasPermission = hasPerm,
                                onRequestPermission = requestStoragePermission,
                                scanning = scanning,
                                progress = scanProgress,
                                scanResult = scanResult,
                                previousSnapshot = prevSnapshot,
                                currentPath = currentPath,
                                storageTotals = storageTotals,
                                isPro = isPro,
                                onRequestPro = openProDialog,
                                onStartScan = { startStorageScan() },
                                onNavigateFolder = { currentPath = it },
                                onDeleteItems = { paths ->
                                    scope.launch {
                                        StorageScanner.deletePaths(paths)
                                        startStorageScan()
                                    }
                                },
                            )
                            WeightTab.JUNK -> JunkScreen(
                                scanResult = scanResult,
                                junkScanning = junkScanning,
                                junkReport = junkReport,
                                onScanJunk = { startJunkScan() },
                                onCleanPaths = { paths ->
                                    scope.launch {
                                        StorageScanner.deletePaths(paths)
                                        startStorageScan()
                                    }
                                },
                            )
                            WeightTab.DUPLICATES -> DuplicatesScreen(
                                scanResult = scanResult,
                                dupScanning = dupScanning,
                                dupResult = dupResult,
                                isPro = isPro,
                                onRequestPro = openProDialog,
                                onFindDuplicates = { startDupScan() },
                                onDeletePaths = { paths ->
                                    scope.launch {
                                        StorageScanner.deletePaths(paths)
                                        startStorageScan()
                                    }
                                },
                            )
                            WeightTab.APPS -> AppsScreen(
                                loading = appsLoading,
                                apps = appsList,
                            )
                            WeightTab.HARDWARE -> HardwareScreen(
                                loading = hwLoading,
                                report = hwReport,
                                isWideScreen = isWideScreen,
                                isPlayStore = BuildConfig.IS_PLAY_STORE,
                                isPro = isPro,
                                proPriceLabel = proPriceLabel,
                                onRequestPro = openProDialog,
                                onRestorePro = { billingManager.restorePurchases() },
                                onRefreshHardware = { loadHardware() },
                                appUpdate = appUpdate,
                                checkingUpdate = checkingUpdate,
                                updatingApk = updatingApk,
                                updateProgress = updateProgress,
                                onCheckUpdate = { checkUpdateNow() },
                                onInstallUpdate = { triggerInAppUpdate() },
                            )
                        }
                        }
                    }
                }
            }
            if (showProDialog && !isPro) {
                ProUpgradeDialog(
                    priceLabel = proPriceLabel,
                    statusMessage = billingStatus,
                    onPurchase = {
                        val act = context as? Activity
                        if (act != null) billingManager.launchPurchase(act)
                    },
                    onRestore = { billingManager.restorePurchases() },
                    onDismiss = { showProDialog = false },
                )
            }
        }
    }
}
