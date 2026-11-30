import './style.css';
import {
    GetDrives,
    SelectFolder,
    StartScan,
    CancelScan,
    GetFolderView,
    OpenInExplorer,
    ScanJunk,
    CleanJunk,
    FindDuplicates,
    TrashFiles,
    CheckSoftware,
    UpgradeSoftware,
    UpgradeAllSoftware,
    CheckDrivers,
    CheckWindowsDriverUpdates,
    InstallDriversByIDs,
    GetHardware,
    OpenURL,
    InstallManufacturerUpdater,
    GetInstalledApps,
    GetIconsBatch,
    UninstallApp,
    FindLeftovers,
    GetLargestFiles,
    GetOldLargeFiles,
    GetEmptyDirs,
    GetStartupItems,
    ToggleStartupItem,
    OpenTerminalAt,
    SaveReport,
    GetProcesses,
    KillProcess,
} from '../wailsjs/go/main/App';
import { EventsOn } from '../wailsjs/runtime/runtime';

const PAGE_SIZE = 250;
const DUP_PAGE_SIZE = 60;

const state = {
    theme: localStorage.getItem('weight-theme') || 'dark',
    activeTab: 'disks', // 'disks' | 'duplicates' | 'junk' | 'apps' | 'updates' | 'hardware'

    // Disk explorer
    drives: [],
    selectedRoot: '',
    scanning: false,
    progress: null,
    view: null,
    error: '',
    searchQuery: '',
    onlyFolders: false,
    diskMode: 'browse', // 'browse' | 'top100' | 'old' | 'empty'
    topFiles: null,
    oldFiles: null,
    emptyDirs: null,
    visibleLimit: PAGE_SIZE,
    contextMenu: null, // { x, y, path, name, isDir }
    diskToast: '',

    // Duplicates
    dupScanning: false,
    dupCleaning: false,
    dupResult: null,
    dupError: '',
    dupSelected: new Set(),
    dupExpanded: new Set(),
    dupVisibleLimit: DUP_PAGE_SIZE,
    dupLastClean: null,
    showDupConfirm: false,

    // Junk
    junkScanning: false,
    junkCleaning: false,
    junkResult: null,
    junkError: '',
    junkSelected: new Set(),
    junkExpanded: new Set(),
    junkLastClean: null,
    showCleanConfirm: false,

    // Updates (Software & Drivers)
    updatesSubTab: 'software', // 'software' | 'drivers'
    swScanning: false,
    swResult: null,
    swError: '',
    swUpgradingId: '', // '' | '__all__' | package id
    swToast: '',

    drvScanning: false,
    drvResult: null,
    drvError: '',
    drvFilter: 'key', // 'key' | 'obsolete' | 'all'
    drvExpanded: new Set(),
    drvCheckingOnline: false,
    drvToast: '',
    installingVendorId: '',

    // Hardware & Live Processes
    hwSubTab: 'specs', // 'specs' | 'processes'
    hwLoading: false,
    hwResult: null,
    hwError: '',
    hwCopied: false,

    procLoading: false,
    procResult: null,
    procError: '',
    procAutoRefresh: false,
    procToast: '',
    procQuery: '',

    // Uninstaller & Startup (Programas)
    appsSubTab: 'installed', // 'installed' | 'startup'
    appsLoading: false,
    appsResult: null,
    appsError: '',
    appsQuery: '',
    appsSort: 'size', // 'size' | 'name' | 'date'
    appsToast: '',
    appsUninstallingId: '',
    appConfirmTarget: null,
    leftoversAppName: '',
    leftoversItems: [],

    startupLoading: false,
    startupResult: null,
    startupError: '',
    startupToast: '',
};

function formatBytes(bytes) {
    if (bytes === null || bytes === undefined || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const val = bytes / Math.pow(1024, i);
    const decimals = i === 0 ? 0 : val >= 100 ? 1 : 2;
    return `${val.toFixed(decimals)} ${units[i]}`;
}

function formatNumber(n) {
    return new Intl.NumberFormat('es-ES').format(n || 0);
}

function formatDuration(ms) {
    if (!ms || ms < 1000) return `${ms || 0} ms`;
    const secs = ms / 1000;
    if (secs < 60) return `${secs.toFixed(1)} s`;
    const mins = Math.floor(secs / 60);
    const rem = (secs % 60).toFixed(0).padStart(2, '0');
    return `${mins}m ${rem}s`;
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function barLevelClass(pct) {
    if (pct >= 50) return 'high';
    if (pct >= 20) return 'med';
    return 'low';
}

const icons = {
    folder: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`,
    file: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`,
    up: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>`,
    external: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`,
    chevron: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`,
    sun: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`,
    moon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`,
};

function applyTheme() {
    if (state.theme === 'light') {
        document.documentElement.setAttribute('data-theme', 'light');
    } else {
        document.documentElement.removeAttribute('data-theme');
    }
    localStorage.setItem('weight-theme', state.theme);
}
applyTheme();

let procTimer = null;
function syncProcTimer() {
    if (procTimer) {
        clearInterval(procTimer);
        procTimer = null;
    }
    if (state.activeTab === 'hardware' && state.hwSubTab === 'processes' && state.procAutoRefresh) {
        procTimer = setInterval(() => {
            if (!state.procLoading) runProcessesCheck(true);
        }, 3000);
    }
}

// ---------------- Disk Explorer Actions ----------------

async function loadDrives() {
    try {
        state.drives = (await GetDrives()) || [];
    } catch (err) {
        console.error('Error cargando discos:', err);
        state.drives = [];
    }
    render();
}

async function beginScan(path) {
    if (!path) return;
    state.selectedRoot = path;
    state.scanning = true;
    state.error = '';
    state.dupResult = null;
    state.dupError = '';
    state.dupSelected = new Set();
    state.dupExpanded = new Set();
    state.dupLastClean = null;
    state.progress = {
        rootPath: path,
        scannedBytes: 0,
        scannedFiles: 0,
        scannedDirs: 0,
        currentPath: path,
        elapsedMs: 0,
    };
    state.searchQuery = '';
    state.diskMode = 'browse';
    state.topFiles = null;
    state.oldFiles = null;
    state.emptyDirs = null;
    state.contextMenu = null;
    state.diskToast = '';
    state.visibleLimit = PAGE_SIZE;
    render();

    try {
        await StartScan(path);
    } catch (err) {
        state.scanning = false;
        state.error = String(err);
        render();
    }
}

async function navigateToFolder(path) {
    if (!path || state.scanning) return;
    try {
        const view = await GetFolderView(path);
        state.view = view;
        state.searchQuery = '';
        state.visibleLimit = PAGE_SIZE;
        render();
        const mainEl = document.querySelector('.main-content');
        if (mainEl) mainEl.scrollTop = 0;
    } catch (err) {
        console.error('Error navegando carpeta:', err);
    }
}

async function pickCustomFolder() {
    try {
        const folder = await SelectFolder();
        if (folder) beginScan(folder);
    } catch (err) {
        console.error('Error eligiendo carpeta:', err);
    }
}

function getFilteredItems() {
    if (!state.view || !state.view.items) return [];
    const q = state.searchQuery.trim().toLowerCase();
    return state.view.items.filter((item) => {
        if (state.onlyFolders && !item.isDir) return false;
        if (q && !item.name.toLowerCase().includes(q)) return false;
        return true;
    });
}

// ---------------- Duplicates Actions ----------------

async function runDuplicatesScan() {
    if (!state.view || state.scanning) return;
    state.dupScanning = true;
    state.dupError = '';
    state.dupVisibleLimit = DUP_PAGE_SIZE;
    render();

    try {
        const res = await FindDuplicates(10 * 1024);
        state.dupResult = res;
        state.dupSelected = new Set();
        state.dupExpanded = new Set();
        if (res && res.groups && res.groups.length > 0) {
            // Expand the first 3 largest groups by default
            res.groups.slice(0, 3).forEach((g) => state.dupExpanded.add(g.id));
        }
    } catch (err) {
        state.dupError = String(err);
    } finally {
        state.dupScanning = false;
        render();
    }
}

function getSelectedDupStats() {
    if (!state.dupResult || !state.dupResult.groups) {
        return { count: 0, bytes: 0, paths: [] };
    }
    let count = 0;
    let bytes = 0;
    const paths = [];
    for (const g of state.dupResult.groups) {
        for (const f of g.files) {
            if (state.dupSelected.has(f.path)) {
                count++;
                bytes += g.size;
                paths.push(f.path);
            }
        }
    }
    return { count, bytes, paths };
}

function selectKeepOnePerGroup() {
    if (!state.dupResult || !state.dupResult.groups) return;
    state.dupSelected = new Set();
    for (const g of state.dupResult.groups) {
        // Keep index 0 (oldest/original), select all extra copies
        for (let i = 1; i < g.files.length; i++) {
            state.dupSelected.add(g.files[i].path);
        }
    }
    render();
}

async function executeDupTrash() {
    const stats = getSelectedDupStats();
    if (stats.count === 0) return;

    state.showDupConfirm = false;
    state.dupCleaning = true;
    state.dupLastClean = null;
    render();

    try {
        const res = await TrashFiles(stats.paths);
        state.dupLastClean = res;

        // Remove trashed paths locally from current dupResult so UI updates immediately
        const trashedSet = new Set(stats.paths);
        if (state.dupResult && state.dupResult.groups) {
            const updatedGroups = [];
            let totalWasted = 0;
            let totalDupFiles = 0;
            for (const g of state.dupResult.groups) {
                const remaining = g.files.filter((f) => !trashedSet.has(f.path));
                if (remaining.length >= 2) {
                    const wasted = g.size * (remaining.length - 1);
                    updatedGroups.push({
                        ...g,
                        files: remaining,
                        count: remaining.length,
                        wastedBytes: wasted,
                    });
                    totalWasted += wasted;
                    totalDupFiles += remaining.length - 1;
                }
            }
            state.dupResult = {
                ...state.dupResult,
                groups: updatedGroups,
                totalGroups: updatedGroups.length,
                totalWastedBytes: totalWasted,
                totalDuplicateFiles: totalDupFiles,
            };
        }
        state.dupSelected = new Set();
        await loadDrives();
    } catch (err) {
        state.dupError = String(err);
    } finally {
        state.dupCleaning = false;
        render();
    }
}

// ---------------- Junk Analyzer Actions ----------------

async function runJunkScan() {
    state.junkScanning = true;
    state.junkError = '';
    render();

    try {
        const res = await ScanJunk();
        state.junkResult = res;
        state.junkSelected = new Set();
        state.junkExpanded = new Set();

        if (res && res.categories) {
            res.categories.forEach((cat, idx) => {
                if (idx === 0) state.junkExpanded.add(cat.id);
                if (cat.safety === 'safe') {
                    cat.items.forEach((it) => state.junkSelected.add(it.id));
                }
            });
        }
    } catch (err) {
        state.junkError = String(err);
    } finally {
        state.junkScanning = false;
        render();
    }
}

function getSelectedJunkStats() {
    if (!state.junkResult || !state.junkResult.categories) {
        return { count: 0, bytes: 0, paths: [], emptyRecycleBin: false };
    }
    let count = 0;
    let bytes = 0;
    const paths = [];
    let emptyRecycleBin = false;

    for (const cat of state.junkResult.categories) {
        for (const item of cat.items) {
            if (state.junkSelected.has(item.id)) {
                count++;
                bytes += item.size;
                if (item.path === 'recycle://all') {
                    emptyRecycleBin = true;
                } else {
                    paths.push(item.path);
                }
            }
        }
    }
    return { count, bytes, paths, emptyRecycleBin };
}

function selectSafeJunkOnly() {
    if (!state.junkResult || !state.junkResult.categories) return;
    state.junkSelected = new Set();
    for (const cat of state.junkResult.categories) {
        if (cat.safety === 'safe') {
            for (const item of cat.items) {
                state.junkSelected.add(item.id);
            }
        }
    }
    render();
}

async function executeJunkClean() {
    const stats = getSelectedJunkStats();
    if (stats.count === 0) return;

    state.showCleanConfirm = false;
    state.junkCleaning = true;
    state.junkLastClean = null;
    render();

    try {
        const res = await CleanJunk({
            paths: stats.paths,
            emptyRecycleBin: stats.emptyRecycleBin,
            sendToRecycleBin: true,
        });
        state.junkLastClean = res;
        await loadDrives();
        await runJunkScan();
    } catch (err) {
        state.junkError = String(err);
    } finally {
        state.junkCleaning = false;
        render();
    }
}

// ---------------- Updates (Software & Drivers) Actions ----------------

async function runSoftwareCheck() {
    state.swScanning = true;
    state.swError = '';
    render();
    try {
        const res = await CheckSoftware();
        state.swResult = res;
        if (res && res.error) state.swError = res.error;
    } catch (err) {
        state.swError = String(err);
    } finally {
        state.swScanning = false;
        render();
    }
}

async function runUpgradeOne(id, name) {
    if (!id || state.swUpgradingId) return;
    state.swUpgradingId = id;
    state.swToast = '';
    render();
    try {
        const res = await UpgradeSoftware(id);
        state.swToast = res.success
            ? `${name} se actualizó correctamente.`
            : `${name}: ${res.message}`;
        if (res.success) {
            await runSoftwareCheck();
        }
    } catch (err) {
        state.swToast = `Error actualizando ${name}: ${err}`;
    } finally {
        state.swUpgradingId = '';
        render();
    }
}

async function runUpgradeAll() {
    if (state.swUpgradingId) return;
    state.swUpgradingId = '__all__';
    state.swToast = '';
    render();
    try {
        const res = await UpgradeAllSoftware();
        state.swToast = res.message;
        await runSoftwareCheck();
    } catch (err) {
        state.swToast = `Error al actualizar: ${err}`;
    } finally {
        state.swUpgradingId = '';
        render();
    }
}

async function runDriversCheck() {
    state.drvScanning = true;
    state.drvError = '';
    render();
    try {
        const [drvRes, hwRes] = await Promise.all([
            CheckDrivers(),
            state.hwResult ? Promise.resolve(state.hwResult) : GetHardware().catch(() => null),
        ]);
        state.drvResult = drvRes;
        if (hwRes && !state.hwResult) state.hwResult = hwRes;
        state.drvExpanded = new Set();
        if (drvRes && drvRes.groups) {
            drvRes.groups.forEach((g, idx) => {
                if (g.updatesCount > 0 || idx < 2) state.drvExpanded.add(g.classId);
            });
        }
        state.drvScanning = false;
        render();

        // Fetch online WHQL driver updates in the background without blocking the UI
        hydrateOnlineDriverUpdates();
    } catch (err) {
        state.drvError = String(err);
        state.drvScanning = false;
        render();
    }
}

async function hydrateOnlineDriverUpdates() {
    if (!state.drvResult || state.drvCheckingOnline) return;
    state.drvCheckingOnline = true;
    render();
    try {
        const wuRes = await CheckWindowsDriverUpdates();
        const updates = wuRes?.updates || [];
        if (updates.length > 0 && state.drvResult && state.drvResult.groups) {
            const matched = new Set();
            for (const g of state.drvResult.groups) {
                g.updatesCount = 0;
                for (const d of g.drivers || []) {
                    const dName = (d.deviceName || '').toLowerCase();
                    const dClass = (d.deviceClass || '').toLowerCase();
                    const dManufFirst = ((d.manufacturer || '').toLowerCase().split(/\s+/)[0]) || '';
                    for (let i = 0; i < updates.length; i++) {
                        if (matched.has(i)) continue;
                        const u = updates[i];
                        const uModel = (u.driverModel || '').trim().toLowerCase();
                        const uTitle = (u.title || '').toLowerCase();
                        const uClass = (u.driverClass || '').toLowerCase();
                        const modelMatch = uModel && (dName.includes(uModel) || uModel.includes(dName));
                        const classMatch = uClass && dClass && uClass.includes(dClass) && dManufFirst && uTitle.includes(dManufFirst);
                        if (modelMatch || classMatch) {
                            d.updateAvailable = true;
                            d.updateId = u.updateId;
                            d.updateTitle = u.title;
                            d.updateSize = u.sizeBytes || 0;
                            g.updatesCount++;
                            matched.add(i);
                            state.drvExpanded.add(g.classId);
                            break;
                        }
                    }
                }
            }
            const unmatched = updates.filter((_, i) => !matched.has(i));
            state.drvResult.pendingUpdates = updates.length;
            state.drvResult.unmatchedUpdates = unmatched;
            state.drvResult.groups.sort((a, b) => (b.updatesCount > 0) - (a.updatesCount > 0));
        }
    } catch (err) {
        console.error('Error buscando actualizaciones online:', err);
    } finally {
        state.drvCheckingOnline = false;
        render();
    }
}

async function runInstallSpecificDrivers(updateIds, label) {
    state.drvToast = '';
    render();
    try {
        const res = await InstallDriversByIDs(updateIds || [], label || 'hardware');
        state.drvToast = res.message;
    } catch (err) {
        state.drvToast = `Error instalando driver: ${err}`;
    }
    render();
}

async function runInstallVendorTool(wingetId, toolName) {
    if (!wingetId || state.installingVendorId) return;
    state.installingVendorId = wingetId;
    state.drvToast = '';
    render();
    try {
        const res = await InstallManufacturerUpdater(wingetId);
        state.drvToast = `${toolName}: ${res.message}`;
    } catch (err) {
        state.drvToast = `Error instalando ${toolName}: ${err}`;
    } finally {
        state.installingVendorId = '';
        render();
    }
}

async function runHardwareCheck() {
    state.hwLoading = true;
    state.hwError = '';
    state.hwCopied = false;
    render();
    try {
        state.hwResult = await GetHardware();
    } catch (err) {
        state.hwError = String(err);
    } finally {
        state.hwLoading = false;
        render();
    }
}

function copyHardwareSummary() {
    const h = state.hwResult;
    if (!h) return;
    const lines = [
        `Equipo: ${h.systemVendor} ${h.systemModel} (${h.computerName})`,
        `SO: ${h.osName} (${h.osVersion}, ${h.osArch})`,
        `CPU: ${h.cpu?.name} (${h.cpu?.cores} núcleos / ${h.cpu?.threads} hilos)`,
        `RAM: ${formatBytes(h.totalRam)} (${(h.ramSticks || []).length} módulos)`,
        `GPU: ${(h.gpus || []).map((g) => g.name).join(', ')}`,
        `Placa madre: ${h.motherboard?.manufacturer} ${h.motherboard?.product} (BIOS ${h.motherboard?.biosVersion})`,
        `Discos: ${(h.disks || []).map((d) => `${d.model} (${formatBytes(d.size)})`).join(', ')}`,
    ];
    navigator.clipboard.writeText(lines.join('\n')).then(() => {
        state.hwCopied = true;
        render();
        setTimeout(() => {
            state.hwCopied = false;
            render();
        }, 2000);
    });
}

// ---------------- Uninstaller (Programas) Actions ----------------

async function hydrateIconsForList(items, isStartup = false) {
    if (!items || items.length === 0) return;
    const reqs = items
        .filter((it) => !it.icon)
        .map((it) => ({
            id: it.id,
            icon: isStartup ? '' : it.displayIcon || '',
            command: isStartup ? it.command || '' : it.uninstallString || '',
        }));
    if (reqs.length === 0) return;
    try {
        const iconMap = await GetIconsBatch(reqs);
        if (!iconMap) return;
        let changed = false;
        for (const it of items) {
            if (iconMap[it.id]) {
                it.icon = iconMap[it.id];
                changed = true;
            }
        }
        if (changed && state.activeTab === 'apps') render();
    } catch (err) {
        console.error('Error cargando iconos:', err);
    }
}

async function runAppsCheck(silent = false) {
    if (!silent) {
        state.appsLoading = true;
        state.appsError = '';
        render();
    }
    try {
        state.appsResult = await GetInstalledApps();
        state.appsLoading = false;
        if (!silent || state.activeTab === 'apps') render();
        hydrateIconsForList(state.appsResult?.items, false);
    } catch (err) {
        state.appsError = String(err);
        state.appsLoading = false;
        if (!silent) render();
    }
}

async function executeUninstallApp() {
    const target = state.appConfirmTarget;
    if (!target || state.appsUninstallingId) return;
    state.appConfirmTarget = null;
    state.appsUninstallingId = target.id;
    state.appsToast = '';
    state.leftoversAppName = '';
    state.leftoversItems = [];
    render();
    try {
        const res = await UninstallApp(
            target.name,
            target.quietUninstallString || '',
            target.uninstallString || '',
            Boolean(target.isUserScoped)
        );
        state.appsToast = res.message;
        if (res.success) {
            const leftovers = (await FindLeftovers(target.name, target.installLocation || '')) || [];
            if (leftovers.length > 0) {
                state.leftoversAppName = target.name;
                state.leftoversItems = leftovers;
            }
            await runAppsCheck();
        }
    } catch (err) {
        state.appsToast = `Error desinstalando ${target.name}: ${err}`;
    } finally {
        state.appsUninstallingId = '';
        render();
    }
}

async function cleanLeftoversNow() {
    if (!state.leftoversItems.length) return;
    const paths = state.leftoversItems.map((it) => it.path);
    try {
        const res = await TrashFiles(paths);
        state.appsToast = `Residuos eliminados: ${formatBytes(res.freedBytes)} enviados a la Papelera.`;
        state.leftoversAppName = '';
        state.leftoversItems = [];
    } catch (err) {
        state.appsToast = `Error limpiando residuos: ${err}`;
    }
    render();
}

async function runStartupCheck(silent = false) {
    if (!silent) {
        state.startupLoading = true;
        state.startupError = '';
        render();
    }
    try {
        state.startupResult = await GetStartupItems();
        state.startupLoading = false;
        if (!silent || state.activeTab === 'apps') render();
        hydrateIconsForList(state.startupResult?.items, true);
    } catch (err) {
        state.startupError = String(err);
        state.startupLoading = false;
        if (!silent) render();
    }
}

async function handleToggleStartup(name, scope, enabled) {
    state.startupToast = '';
    try {
        const res = await ToggleStartupItem(name, scope, enabled);
        state.startupToast = res.message;
        await runStartupCheck();
    } catch (err) {
        state.startupToast = `Error: ${err}`;
        render();
    }
}

async function setDiskMode(mode) {
    if (!state.view) return;
    state.diskMode = state.diskMode === mode ? 'browse' : mode;
    state.contextMenu = null;
    if (state.diskMode === 'top100' && !state.topFiles) {
        state.topFiles = (await GetLargestFiles(100).catch(() => [])) || [];
    } else if (state.diskMode === 'old' && !state.oldFiles) {
        state.oldFiles = (await GetOldLargeFiles(100, 5 * 1024 * 1024, 365).catch(() => [])) || [];
    } else if (state.diskMode === 'empty' && !state.emptyDirs) {
        state.emptyDirs = (await GetEmptyDirs(200).catch(() => [])) || [];
    }
    render();
}

function csvCell(val) {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
        return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
}

async function exportDiskCSV() {
    const items = getActiveDiskItems();
    if (!items.length) return;
    const rows = ['Nombre,Tipo,Tamaño (Bytes),Tamaño,Ruta'];
    for (const it of items) {
        rows.push([
            csvCell(it.name),
            it.isDir ? 'Carpeta' : 'Archivo',
            it.size,
            csvCell(formatBytes(it.size)),
            csvCell(it.path),
        ].join(','));
    }
    const saved = await SaveReport('weight_discos.csv', rows.join('\r\n')).catch(() => '');
    if (saved) {
        state.diskToast = `Reporte exportado en ${saved}`;
        render();
    }
}

async function exportAppsCSV() {
    const items = getFilteredApps();
    if (!items.length) return;
    const rows = ['Programa,Fabricante,Versión,Tamaño,Fecha,Ubicación'];
    for (const a of items) {
        rows.push([
            csvCell(a.name),
            csvCell(a.publisher),
            csvCell(a.version),
            csvCell(a.sizeBytes > 0 ? formatBytes(a.sizeBytes) : ''),
            csvCell(a.installDate),
            csvCell(a.installLocation),
        ].join(','));
    }
    const saved = await SaveReport('weight_programas.csv', rows.join('\r\n')).catch(() => '');
    if (saved) {
        state.appsToast = `Lista exportada en ${saved}`;
        render();
    }
}

async function exportHardwareTXT() {
    const h = state.hwResult;
    if (!h) return;
    const lines = [
        `=== REPORTE DE HARDWARE — WEIGHT ===`,
        `Equipo: ${h.systemVendor} ${h.systemModel} (${h.computerName})`,
        `Serial: ${h.systemSerial || '—'}`,
        `SO: ${h.osName} (Build ${h.osBuild || h.osVersion}, ${h.osArch})`,
        `Encendido: ${h.uptimeLabel || '—'}`,
        h.battery?.present ? `Batería: ${h.battery.chargePercent}% (${h.battery.status})${h.battery.healthPercent > 0 ? ` · Salud ${h.battery.healthPercent}%` : ''}` : '',
        ``,
        `CPU: ${h.cpu?.name}`,
        `Núcleos/Hilos: ${h.cpu?.cores} / ${h.cpu?.threads} · Socket ${h.cpu?.socket || '—'}`,
        ``,
        `RAM Total: ${formatBytes(h.totalRam)} (${formatBytes(h.usedRam)} usados / ${formatBytes(h.freeRam)} libres)`,
        ...(h.ramSticks || []).map((r, i) => `  - Módulo ${i + 1}: ${formatBytes(r.capacity)} ${r.memType || ''} ${r.speedMHz || ''} MHz (${r.manufacturer || ''})`),
        ``,
        `GPU:`,
        ...(h.gpus || []).map((g) => `  - ${g.name} | VRAM: ${formatBytes(g.adapterRam)} | Driver: ${g.driverVersion} (${g.driverDate})${g.tempC > 0 ? ` | ${g.tempC}°C` : ''}`),
        ``,
        `Placa madre: ${h.motherboard?.manufacturer} ${h.motherboard?.product} | BIOS: ${h.motherboard?.biosVersion} (${h.motherboard?.biosDate})`,
        ``,
        `Almacenamiento:`,
        ...(h.disks || []).map((d) => `  - ${d.model} | ${formatBytes(d.size)} | ${d.interfaceType} ${d.mediaType} | Salud: ${d.healthStatus || '—'}${d.tempC > 0 ? ` | ${d.tempC}°C` : ''}`),
        ``,
        `Red:`,
        ...(h.network || []).map((n) => `  - ${n.name} (${n.status}) | IP: ${n.ipv4 || '—'} | MAC: ${n.macAddress || '—'}`),
    ].filter((l) => l !== undefined);

    const saved = await SaveReport('weight_hardware.txt', lines.join('\r\n')).catch(() => '');
    if (saved) {
        state.hwCopied = true;
        render();
        setTimeout(() => {
            state.hwCopied = false;
            render();
        }, 2000);
    }
}

async function runProcessesCheck(silent = false) {
    if (!silent) {
        state.procLoading = true;
        state.procError = '';
        render();
    }
    try {
        state.procResult = await GetProcesses();
    } catch (err) {
        state.procError = String(err);
    } finally {
        state.procLoading = false;
        render();
    }
}

async function handleKillProcess(pid, name) {
    state.procToast = '';
    try {
        const res = await KillProcess(pid);
        state.procToast = `${name}: ${res.message}`;
        if (res.success) await runProcessesCheck(true);
    } catch (err) {
        state.procToast = `Error cerrando ${name}: ${err}`;
    }
    render();
}

async function trashSingleItem(path, name) {
    state.contextMenu = null;
    try {
        const res = await TrashFiles([path]);
        state.diskToast = `"${name}" enviado a la Papelera (${formatBytes(res.freedBytes)}).`;
        // Remove locally from cached lists so UI updates immediately
        if (state.topFiles) state.topFiles = state.topFiles.filter((x) => x.path !== path);
        if (state.oldFiles) state.oldFiles = state.oldFiles.filter((x) => x.path !== path);
        if (state.emptyDirs) state.emptyDirs = state.emptyDirs.filter((x) => x.path !== path);
        if (state.view && state.view.items) state.view.items = state.view.items.filter((x) => x.path !== path);
    } catch (err) {
        state.diskToast = `Error moviendo a Papelera: ${err}`;
    }
    render();
}

async function trashAllEmptyDirs() {
    if (!state.emptyDirs || !state.emptyDirs.length) return;
    const paths = state.emptyDirs.map((d) => d.path);
    try {
        const res = await TrashFiles(paths);
        state.diskToast = `${res.deletedItems} carpetas vacías enviadas a la Papelera.`;
        state.emptyDirs = [];
    } catch (err) {
        state.diskToast = `Error limpiando carpetas vacías: ${err}`;
    }
    render();
}

function getActiveDiskItems() {
    const q = state.searchQuery.trim().toLowerCase();
    if (state.diskMode === 'top100') {
        return (state.topFiles || []).filter((it) => !q || it.name.toLowerCase().includes(q) || it.path.toLowerCase().includes(q));
    }
    if (state.diskMode === 'old') {
        return (state.oldFiles || []).filter((it) => !q || it.name.toLowerCase().includes(q) || it.path.toLowerCase().includes(q));
    }
    if (state.diskMode === 'empty') {
        return (state.emptyDirs || []).filter((it) => !q || it.name.toLowerCase().includes(q) || it.path.toLowerCase().includes(q));
    }
    return getFilteredItems();
}

function getFilteredApps() {
    const items = state.appsResult?.items || [];
    const q = state.appsQuery.trim().toLowerCase();
    const filtered = q
        ? items.filter(
              (a) =>
                  a.name.toLowerCase().includes(q) ||
                  (a.publisher && a.publisher.toLowerCase().includes(q))
          )
        : [...items];

    if (state.appsSort === 'name') {
        filtered.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    } else if (state.appsSort === 'date') {
        filtered.sort((a, b) => (b.installDate || '').localeCompare(a.installDate || ''));
    } else {
        filtered.sort((a, b) => b.sizeBytes - a.sizeBytes || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    }
    return filtered;
}

// ---------------- Renderers ----------------

function renderTopbar() {
    const showDrives = state.activeTab === 'disks' || (state.activeTab === 'duplicates' && !state.view);

    const drivesHtml = state.drives
        .map((d) => {
            const isActive = state.selectedRoot.toLowerCase() === d.path.toLowerCase();
            const pct = Math.min(100, Math.max(0, d.usedPercent || 0));
            return `
                <button class="drive-pill ${isActive ? 'active' : ''}" data-drive="${escapeHtml(d.path)}" title="${escapeHtml(d.label)} · ${formatBytes(d.usedBytes)} de ${formatBytes(d.totalBytes)}">
                    <span class="drive-letter">${escapeHtml(d.path.replace('\\', ''))}</span>
                    <span class="drive-meta">${formatBytes(d.freeBytes)} libres</span>
                    <span class="drive-usage-line">
                        <span class="drive-usage-fill" style="width: ${pct.toFixed(1)}%"></span>
                    </span>
                </button>
            `;
        })
        .join('');

    let rightActions = '';
    if (state.activeTab === 'disks') {
        rightActions = `
            ${state.selectedRoot ? `<button id="btn-rescan" class="btn btn-ghost" ${state.scanning ? 'disabled' : ''}>Re-escanear</button>` : ''}
            <button id="btn-pick-folder" class="btn" ${state.scanning ? 'disabled' : ''}>Elegir carpeta</button>
        `;
    } else if (state.activeTab === 'duplicates') {
        rightActions = state.view
            ? `<button id="btn-rescan-dups" class="btn" ${state.dupScanning || state.dupCleaning || state.scanning ? 'disabled' : ''}>Re-analizar</button>`
            : `<button id="btn-pick-folder" class="btn" ${state.scanning ? 'disabled' : ''}>Elegir carpeta</button>`;
    } else if (state.activeTab === 'junk') {
        rightActions = `<button id="btn-rescan-junk" class="btn" ${state.junkScanning || state.junkCleaning ? 'disabled' : ''}>Re-analizar</button>`;
    } else if (state.activeTab === 'apps') {
        rightActions = `<button id="btn-rescan-apps" class="btn" ${state.appsLoading ? 'disabled' : ''}>Actualizar lista</button>`;
    } else if (state.activeTab === 'updates') {
        const busy = state.swScanning || state.drvScanning || Boolean(state.swUpgradingId);
        rightActions = `<button id="btn-rescan-updates" class="btn" ${busy ? 'disabled' : ''}>Re-analizar</button>`;
    } else {
        rightActions = `<button id="btn-rescan-hw" class="btn" ${state.hwLoading ? 'disabled' : ''}>Actualizar</button>`;
    }

    return `
        <header class="topbar">
            <div class="topbar-row">
                <div class="topbar-left">
                    <span class="brand-title">Weight</span>
                    <nav class="mode-tabs">
                        <button class="mode-tab ${state.activeTab === 'disks' ? 'active' : ''}" data-tab="disks">Discos</button>
                        <button class="mode-tab ${state.activeTab === 'duplicates' ? 'active' : ''}" data-tab="duplicates">Repetidos</button>
                        <button class="mode-tab ${state.activeTab === 'junk' ? 'active' : ''}" data-tab="junk">Basura</button>
                        <button class="mode-tab ${state.activeTab === 'apps' ? 'active' : ''}" data-tab="apps">Programas</button>
                        <button class="mode-tab ${state.activeTab === 'updates' ? 'active' : ''}" data-tab="updates">Actualizaciones</button>
                        <button class="mode-tab ${state.activeTab === 'hardware' ? 'active' : ''}" data-tab="hardware">Hardware</button>
                    </nav>
                </div>
                <div class="topbar-actions">
                    ${rightActions}
                    <button id="btn-toggle-theme" class="btn btn-ghost" title="${state.theme === 'light' ? 'Cambiar a tema oscuro' : 'Cambiar a tema claro'}">
                        ${state.theme === 'light' ? icons.moon : icons.sun}
                    </button>
                </div>
            </div>
            ${
                showDrives
                    ? `<div class="drives-strip">${drivesHtml || '<span style="color: var(--text-muted); font-size: 12px;">Detectando discos...</span>'}</div>`
                    : ''
            }
        </header>
    `;
}

function renderScanBanner() {
    if (!state.scanning || !state.progress) return '';
    if (state.activeTab === 'junk' || state.activeTab === 'apps' || state.activeTab === 'updates' || state.activeTab === 'hardware') return '';
    const p = state.progress;
    return `
        <section class="scan-banner">
            <div class="scan-status">
                <div class="spinner"></div>
                <div class="scan-text" title="${escapeHtml(p.currentPath)}">
                    <strong>${formatBytes(p.scannedBytes)}</strong> · ${formatNumber(p.scannedDirs)} carpetas · ${escapeHtml(p.currentPath)}
                </div>
            </div>
            <button id="btn-cancel-scan" class="btn btn-ghost">Detener</button>
        </section>
    `;
}

function renderNavBar() {
    if (state.activeTab !== 'disks' || !state.view) return '';
    const v = state.view;
    const crumbsHtml = (v.breadcrumbs || [])
        .map((c, idx, arr) => {
            const isLast = idx === arr.length - 1;
            const sep = idx > 0 ? '<span class="crumb-sep">/</span>' : '';
            return `${sep}<button class="crumb ${isLast ? 'current' : ''}" data-nav="${escapeHtml(c.path)}">${escapeHtml(c.name)}</button>`;
        })
        .join('');

    return `
        <div class="nav-bar">
            <div class="nav-left">
                <button id="btn-up" class="btn btn-ghost" ${!v.parentPath || state.scanning ? 'disabled' : ''} title="Subir (Backspace)">
                    ${icons.up}
                </button>
                <nav class="breadcrumbs" aria-label="Ruta actual">
                    ${crumbsHtml}
                </nav>
            </div>
            <div class="nav-right">
                <span class="nav-total" title="${formatNumber(v.dirCount)} carpetas · ${formatNumber(v.fileCount)} archivos · ${formatDuration(v.elapsedMs)}">
                    <strong>${formatBytes(v.totalSize)}</strong>
                </span>
                <input id="search-input" class="search-input" type="text" placeholder="Filtrar..." value="${escapeHtml(state.searchQuery)}" />
                <button class="filter-pill ${state.diskMode === 'top100' ? 'active' : ''}" data-disk-mode="top100" title="Los 100 archivos más pesados del disco">
                    Top 100
                </button>
                <button class="filter-pill ${state.diskMode === 'old' ? 'active' : ''}" data-disk-mode="old" title="Archivos >5 MB sin modificar hace más de 1 año">
                    Olvidados
                </button>
                <button class="filter-pill ${state.diskMode === 'empty' ? 'active' : ''}" data-disk-mode="empty" title="Carpetas vacías encontradas">
                    Vacías
                </button>
                <button id="btn-toggle-dirs" class="filter-pill ${state.onlyFolders && state.diskMode === 'browse' ? 'active' : ''}" ${state.diskMode !== 'browse' ? 'disabled' : ''} title="Mostrar solo carpetas">
                    Solo carpetas
                </button>
                <button id="btn-export-disk" class="btn btn-ghost" title="Exportar tabla a CSV">CSV</button>
            </div>
        </div>
    `;
}

function renderDisksMain() {
    if (state.error) {
        return `
            <main class="main-content">
                <div class="empty-state">
                    <h2>No se pudo completar el escaneo</h2>
                    <p>${escapeHtml(state.error)}</p>
                </div>
            </main>
        `;
    }

    if (!state.view) {
        return `
            <main class="main-content">
                <div class="empty-state">
                    <h2>${state.scanning ? 'Escaneando...' : 'Elige un disco o una carpeta'}</h2>
                    <p>${
                        state.scanning
                            ? 'Calculando el peso de tus carpetas.'
                            : 'Selecciona un disco arriba para ver qué carpetas ocupan más espacio.'
                    }</p>
                </div>
            </main>
        `;
    }

    const filtered = getActiveDiskItems();
    const diskToastHtml = state.diskToast
        ? `
            <div style="padding: 10px 24px 0;">
                <div class="junk-toast">
                    <span>${escapeHtml(state.diskToast)}</span>
                    <button id="btn-dismiss-disk-toast" class="btn btn-ghost">✕</button>
                </div>
            </div>
        `
        : '';

    const emptyActionBar =
        state.diskMode === 'empty' && filtered.length > 0
            ? `
                <div style="padding: 10px 24px; border-bottom: 1px solid var(--border); display:flex; align-items:center; justify-content:space-between; gap:12px;">
                    <span style="font-size:12px; color: var(--text-secondary);">${filtered.length} carpetas vacías encontradas</span>
                    <button id="btn-trash-empty-dirs" class="btn btn-danger">Enviar todas a Papelera</button>
                </div>
            `
            : '';

    if (filtered.length === 0) {
        const emptyMsg =
            state.diskMode === 'old'
                ? 'No se encontraron archivos pesados (+5 MB) con más de 1 año sin modificarse.'
                : state.diskMode === 'empty'
                  ? 'No se encontraron carpetas vacías.'
                  : state.searchQuery
                    ? 'Ningún elemento coincide con tu búsqueda.'
                    : 'Esta carpeta está vacía.';
        return `
            <main class="main-content">
                ${diskToastHtml}
                <div class="empty-state">
                    <h2>Sin resultados</h2>
                    <p>${emptyMsg}</p>
                </div>
            </main>
        `;
    }

    const visibleItems = filtered.slice(0, state.visibleLimit);
    const hasMore = filtered.length > state.visibleLimit;
    const isSpecialMode = state.diskMode !== 'browse';

    const rowsHtml = visibleItems
        .map((item) => {
            const pct = Math.min(100, Math.max(0, item.percentOfParent || 0));
            const lvl = barLevelClass(pct);
            const titleMeta = item.isDir
                ? `${item.name} — ${formatNumber(item.fileCount)} archivos, ${formatNumber(item.dirCount)} carpetas`
                : item.path;
            const parentDir = isSpecialMode ? item.path.slice(0, item.path.lastIndexOf('\\')) : '';
            const modDate = state.diskMode === 'old' && item.modTime ? ` · ${new Date(item.modTime * 1000).toISOString().slice(0, 10)}` : '';
            const canDrill = item.isDir && state.diskMode === 'browse';

            return `
                <tr class="item-row ${canDrill ? 'is-dir' : ''}" data-path="${escapeHtml(item.path)}" data-name="${escapeHtml(item.name)}" data-isdir="${item.isDir ? '1' : '0'}">
                    <td>
                        <div class="item-name-cell">
                            <span class="item-icon ${item.isDir ? 'dir' : 'file'}">${item.isDir ? icons.folder : icons.file}</span>
                            <div style="min-width:0; display:flex; flex-direction:column;">
                                <span class="item-name-text" title="${escapeHtml(titleMeta)}">${escapeHtml(item.name)}</span>
                                ${parentDir ? `<span class="top-file-path" title="${escapeHtml(parentDir)}">${escapeHtml(parentDir)}${modDate}</span>` : ''}
                            </div>
                        </div>
                    </td>
                    <td>
                        <div class="weight-bar-wrap">
                            <div class="weight-bar-track">
                                <div class="weight-bar-fill ${lvl}" style="width: ${pct.toFixed(2)}%"></div>
                            </div>
                            <span class="weight-pct">${pct >= 0.1 ? pct.toFixed(1) : pct > 0 ? '<0.1' : '0.0'}%</span>
                        </div>
                    </td>
                    <td class="size-cell">${formatBytes(item.size)}</td>
                    <td class="act-cell">
                        <button class="explorer-btn" data-open="${escapeHtml(item.path)}" title="Abrir en el Explorador">
                            ${icons.external}
                        </button>
                    </td>
                </tr>
            `;
        })
        .join('');

    const loadMoreHtml = hasMore
        ? `
            <div class="load-more-wrap">
                <button id="btn-load-more" class="btn btn-ghost">
                    Mostrar más (${formatNumber(filtered.length - state.visibleLimit)} restantes)
                </button>
            </div>
        `
        : '';

    const ctxMenuHtml = state.contextMenu
        ? `
            <div class="context-menu" id="disk-context-menu" style="left: ${Math.min(state.contextMenu.x, window.innerWidth - 210)}px; top: ${Math.min(state.contextMenu.y, window.innerHeight - 170)}px;">
                <button class="context-item" data-ctx-act="explorer">Abrir en el Explorador</button>
                <button class="context-item" data-ctx-act="copy">Copiar ruta</button>
                <button class="context-item" data-ctx-act="terminal">Abrir terminal aquí</button>
                <div class="context-sep"></div>
                <button class="context-item danger" data-ctx-act="trash">Enviar a la Papelera</button>
            </div>
        `
        : '';

    return `
        <main class="main-content">
            ${diskToastHtml}
            ${emptyActionBar}
            <table class="items-table">
                <thead>
                    <tr>
                        <th class="col-name">Nombre</th>
                        <th class="col-bar">Peso</th>
                        <th class="col-size">Tamaño</th>
                        <th class="col-act"></th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml}
                </tbody>
            </table>
            ${loadMoreHtml}
            ${ctxMenuHtml}
        </main>
    `;
}

function renderDuplicatesMain() {
    if (state.scanning) {
        return `
            <main class="main-content">
                <div class="empty-state">
                    <div class="spinner" style="width: 22px; height: 22px;"></div>
                    <h2>Escaneando archivos...</h2>
                    <p>En cuanto termine el escaneo buscaremos los archivos repetidos automáticamente.</p>
                </div>
            </main>
        `;
    }

    if (!state.view) {
        return `
            <main class="main-content">
                <div class="empty-state">
                    <h2>Primero elige un disco o carpeta</h2>
                    <p>Selecciona un disco arriba o elige una carpeta para detectar archivos idénticos.</p>
                </div>
            </main>
        `;
    }

    if (state.dupScanning || state.dupCleaning) {
        return `
            <main class="main-content">
                <div class="empty-state">
                    <div class="spinner" style="width: 22px; height: 22px;"></div>
                    <h2>${state.dupCleaning ? 'Enviando a la Papelera...' : 'Buscando archivos repetidos...'}</h2>
                    <p>${
                        state.dupCleaning
                            ? 'Moviendo las copias seleccionadas de forma segura.'
                            : `Comparando contenido exacto (SHA-256) en ${escapeHtml(state.view.rootPath)}.`
                    }</p>
                </div>
            </main>
        `;
    }

    if (state.dupError) {
        return `
            <main class="main-content">
                <div class="empty-state">
                    <h2>No se pudieron buscar repetidos</h2>
                    <p>${escapeHtml(state.dupError)}</p>
                    <button id="btn-retry-dups" class="btn" style="margin-top: 8px;">Reintentar</button>
                </div>
            </main>
        `;
    }

    const res = state.dupResult;
    if (!res || !res.groups || res.groups.length === 0) {
        return `
            <main class="main-content">
                <div class="empty-state">
                    <h2>Sin archivos repetidos</h2>
                    <p>No encontramos copias idénticas (mayores a 10 KB) en ${escapeHtml(state.view.rootPath)}.</p>
                </div>
            </main>
        `;
    }

    const sel = getSelectedDupStats();
    const toastHtml = state.dupLastClean
        ? `
            <div class="junk-toast">
                <span>
                    Se enviaron <strong>${formatNumber(state.dupLastClean.deletedItems)} copias</strong> a la Papelera
                    (${formatBytes(state.dupLastClean.freedBytes)} recuperados)
                </span>
                <button id="btn-dismiss-dup-toast" class="btn btn-ghost">✕</button>
            </div>
        `
        : '';

    const visibleGroups = res.groups.slice(0, state.dupVisibleLimit);
    const hasMore = res.groups.length > state.dupVisibleLimit;

    const groupsHtml = visibleGroups
        .map((g) => {
            const expanded = state.dupExpanded.has(g.id);
            const firstName = g.files[0]?.name || 'Archivo';

            const filesHtml = expanded
                ? `
                    <div class="junk-items-list">
                        ${g.files
                            .map((f, idx) => {
                                const checked = state.dupSelected.has(f.path);
                                const isOrig = idx === 0;
                                return `
                                    <div class="junk-item-row">
                                        <label class="junk-item-left">
                                            <input type="checkbox" class="junk-checkbox dup-file-cb" data-path="${escapeHtml(f.path)}" ${checked ? 'checked' : ''} />
                                            <div class="junk-item-meta">
                                                <div style="display:flex; align-items:center; gap:6px;">
                                                    <span class="junk-item-name" title="${escapeHtml(f.path)}">${escapeHtml(f.name)}</span>
                                                    ${isOrig ? '<span class="safety-tag">Original</span>' : ''}
                                                </div>
                                                <span class="junk-item-sub" title="${escapeHtml(f.dir)}">${escapeHtml(f.dir)}</span>
                                            </div>
                                        </label>
                                        <div class="junk-item-right">
                                            <span class="junk-item-size">${formatBytes(g.size)}</span>
                                            <button class="explorer-btn" data-open="${escapeHtml(f.path)}" title="Abrir en el Explorador">
                                                ${icons.external}
                                            </button>
                                        </div>
                                    </div>
                                `;
                            })
                            .join('')}
                    </div>
                `
                : '';

            return `
                <section class="junk-category ${expanded ? 'expanded' : ''}">
                    <div class="junk-cat-header" data-toggle-dup="${escapeHtml(g.id)}">
                        <div class="junk-cat-left">
                            <span class="item-icon">${icons.file}</span>
                            <div class="junk-cat-info">
                                <div class="junk-cat-title-row">
                                    <span class="junk-cat-title">${escapeHtml(firstName)}</span>
                                    <span class="safety-tag">×${g.count} copias</span>
                                </div>
                                <span class="junk-cat-desc">${formatBytes(g.size)} cada uno · ${formatBytes(g.wastedBytes)} desperdiciados</span>
                            </div>
                        </div>
                        <div class="junk-cat-right">
                            <span class="junk-cat-size">${formatBytes(g.wastedBytes)}</span>
                            <span class="junk-chevron">${icons.chevron}</span>
                        </div>
                    </div>
                    ${filesHtml}
                </section>
            `;
        })
        .join('');

    const loadMoreHtml = hasMore
        ? `
            <div class="load-more-wrap">
                <button id="btn-load-more-dups" class="btn btn-ghost">
                    Mostrar más (${formatNumber(res.groups.length - state.dupVisibleLimit)} grupos restantes)
                </button>
            </div>
        `
        : '';

    const modalHtml = state.showDupConfirm
        ? `
            <div class="modal-backdrop">
                <div class="modal-card">
                    <h3>Enviar copias a la Papelera</h3>
                    <p>
                        Se moverán <strong>${sel.count} archivos</strong> (~${formatBytes(sel.bytes)}) a la Papelera de reciclaje de Windows.
                        Podrás restaurarlos si los necesitas.
                    </p>
                    <div class="modal-actions">
                        <button id="btn-cancel-dup-clean" class="btn btn-ghost">Cancelar</button>
                        <button id="btn-confirm-dup-clean" class="btn btn-danger">Enviar a Papelera</button>
                    </div>
                </div>
            </div>
        `
        : '';

    return `
        <main class="main-content">
            <div class="junk-container">
                ${toastHtml}
                <div class="junk-header">
                    <div>
                        <div class="junk-total-label">Espacio en archivos repetidos · ${escapeHtml(res.rootPath)}</div>
                        <div class="junk-total-value">${formatBytes(res.totalWastedBytes)}</div>
                        <div class="junk-total-sub">${formatNumber(res.totalGroups)} grupos · ${formatNumber(res.totalDuplicateFiles)} copias extra · ${formatDuration(res.elapsedMs)}</div>
                    </div>
                    <div class="junk-actions">
                        <button id="btn-keep-one" class="btn btn-ghost">Conservar 1 de cada grupo</button>
                        <button id="btn-open-dup-modal" class="btn btn-primary" ${sel.count === 0 ? 'disabled' : ''}>
                            Enviar a Papelera (${formatBytes(sel.bytes)})
                        </button>
                    </div>
                </div>
                <div class="junk-list">
                    ${groupsHtml}
                </div>
                ${loadMoreHtml}
            </div>
            ${modalHtml}
        </main>
    `;
}

function renderJunkMain() {
    if (state.junkScanning || state.junkCleaning) {
        return `
            <main class="main-content">
                <div class="empty-state">
                    <div class="spinner" style="width: 22px; height: 22px;"></div>
                    <h2>${state.junkCleaning ? 'Limpiando...' : 'Analizando archivos basura...'}</h2>
                    <p>${state.junkCleaning ? 'Liberando espacio de forma segura.' : 'Revisando temporales, cachés y Papelera.'}</p>
                </div>
            </main>
        `;
    }

    if (state.junkError) {
        return `
            <main class="main-content">
                <div class="empty-state">
                    <h2>No se pudo analizar</h2>
                    <p>${escapeHtml(state.junkError)}</p>
                    <button id="btn-retry-junk" class="btn" style="margin-top: 8px;">Reintentar</button>
                </div>
            </main>
        `;
    }

    const res = state.junkResult;
    if (!res || !res.categories || res.categories.length === 0) {
        return `
            <main class="main-content">
                <div class="empty-state">
                    <h2>Todo limpio</h2>
                    <p>No se encontraron archivos temporales ni cachés significativos.</p>
                </div>
            </main>
        `;
    }

    const sel = getSelectedJunkStats();
    const toastHtml = state.junkLastClean
        ? `
            <div class="junk-toast">
                <span>
                    Se liberaron <strong>${formatBytes(state.junkLastClean.freedBytes)}</strong>
                    (${formatNumber(state.junkLastClean.deletedItems)} elementos${
                        state.junkLastClean.skippedItems > 0
                            ? `, ${formatNumber(state.junkLastClean.skippedItems)} en uso omitidos`
                            : ''
                    })
                </span>
                <button id="btn-dismiss-toast" class="btn btn-ghost">✕</button>
            </div>
        `
        : '';

    const categoriesHtml = res.categories
        .map((cat) => {
            const expanded = state.junkExpanded.has(cat.id);
            const allChecked = cat.items.every((it) => state.junkSelected.has(it.id));
            const someChecked = !allChecked && cat.items.some((it) => state.junkSelected.has(it.id));
            const safetyLabel = cat.safety === 'safe' ? 'Seguro' : 'Revisar';

            const itemsHtml = expanded
                ? `
                    <div class="junk-items-list">
                        ${cat.items
                            .map((item) => {
                                const checked = state.junkSelected.has(item.id);
                                return `
                                    <div class="junk-item-row">
                                        <label class="junk-item-left">
                                            <input type="checkbox" class="junk-checkbox junk-item-cb" data-id="${escapeHtml(item.id)}" ${checked ? 'checked' : ''} />
                                            <div class="junk-item-meta">
                                                <span class="junk-item-name" title="${escapeHtml(item.path)}">${escapeHtml(item.name)}</span>
                                                <span class="junk-item-sub">${escapeHtml(item.reason)}</span>
                                            </div>
                                        </label>
                                        <div class="junk-item-right">
                                            <span class="junk-item-size">${formatBytes(item.size)}</span>
                                            <button class="explorer-btn" data-open="${escapeHtml(item.path)}" title="Abrir en el Explorador">
                                                ${icons.external}
                                            </button>
                                        </div>
                                    </div>
                                `;
                            })
                            .join('')}
                    </div>
                `
                : '';

            return `
                <section class="junk-category ${expanded ? 'expanded' : ''}">
                    <div class="junk-cat-header" data-toggle-cat="${escapeHtml(cat.id)}">
                        <div class="junk-cat-left">
                            <input type="checkbox" class="junk-checkbox junk-cat-cb" data-cat-cb="${escapeHtml(cat.id)}" ${allChecked ? 'checked' : ''} data-indeterminate="${someChecked ? '1' : '0'}" />
                            <div class="junk-cat-info">
                                <div class="junk-cat-title-row">
                                    <span class="junk-cat-title">${escapeHtml(cat.name)}</span>
                                    <span class="safety-tag ${cat.safety}">${safetyLabel}</span>
                                </div>
                                <span class="junk-cat-desc">${escapeHtml(cat.description)}</span>
                            </div>
                        </div>
                        <div class="junk-cat-right">
                            <span class="junk-cat-size">${formatBytes(cat.totalSize)}</span>
                            <span class="junk-chevron">${icons.chevron}</span>
                        </div>
                    </div>
                    ${itemsHtml}
                </section>
            `;
        })
        .join('');

    const modalHtml = state.showCleanConfirm
        ? `
            <div class="modal-backdrop" id="clean-modal">
                <div class="modal-card">
                    <h3>Confirmar limpieza</h3>
                    <p>
                        Se limpiarán <strong>${sel.count} elementos</strong> (~${formatBytes(sel.bytes)}).
                        Los temporales y cachés se vaciarán directamente; los archivos de Descargas irán a la Papelera.
                    </p>
                    <div class="modal-actions">
                        <button id="btn-cancel-clean" class="btn btn-ghost">Cancelar</button>
                        <button id="btn-confirm-clean" class="btn btn-danger">Limpiar</button>
                    </div>
                </div>
            </div>
        `
        : '';

    return `
        <main class="main-content">
            <div class="junk-container">
                ${toastHtml}
                <div class="junk-header">
                    <div>
                        <div class="junk-total-label">Espacio recuperable</div>
                        <div class="junk-total-value">${formatBytes(res.totalSize)}</div>
                        <div class="junk-total-sub">${formatNumber(res.totalFiles)} archivos · ${formatBytes(sel.bytes)} seleccionados</div>
                    </div>
                    <div class="junk-actions">
                        <button id="btn-select-safe" class="btn btn-ghost">Solo seguros</button>
                        <button id="btn-open-clean-modal" class="btn btn-primary" ${sel.count === 0 ? 'disabled' : ''}>
                            Limpiar (${formatBytes(sel.bytes)})
                        </button>
                    </div>
                </div>
                <div class="junk-list">
                    ${categoriesHtml}
                </div>
            </div>
            ${modalHtml}
        </main>
    `;
}

function renderUpdatesMain() {
    const subTabsHtml = `
        <div class="subtabs-row">
            <div class="subtabs">
                <button class="filter-pill ${state.updatesSubTab === 'software' ? 'active' : ''}" data-subtab="software">Software</button>
                <button class="filter-pill ${state.updatesSubTab === 'drivers' ? 'active' : ''}" data-subtab="drivers">Drivers</button>
            </div>
            ${
                state.updatesSubTab === 'drivers' && state.drvResult
                    ? `
                        <div class="subtabs">
                            <button class="filter-pill ${state.drvFilter === 'key' ? 'active' : ''}" data-drv-filter="key">Hardware principal</button>
                            <button class="filter-pill ${state.drvFilter === 'obsolete' ? 'active' : ''}" data-drv-filter="obsolete">Solo obsoletos</button>
                            <button class="filter-pill ${state.drvFilter === 'all' ? 'active' : ''}" data-drv-filter="all">Todos</button>
                        </div>
                    `
                    : ''
            }
        </div>
    `;

    // ---- SOFTWARE SUBTAB ----
    if (state.updatesSubTab === 'software') {
        if (state.swScanning) {
            return `
                <main class="main-content">
                    <div class="junk-container">
                        ${subTabsHtml}
                        <div class="empty-state" style="height: 55vh;">
                            <div class="spinner" style="width: 22px; height: 22px;"></div>
                            <h2>Comprobando versiones instaladas...</h2>
                            <p>Consultando actualizaciones disponibles con winget.</p>
                        </div>
                    </div>
                </main>
            `;
        }

        if (state.swError) {
            return `
                <main class="main-content">
                    <div class="junk-container">
                        ${subTabsHtml}
                        <div class="empty-state" style="height: 55vh;">
                            <h2>No se pudo consultar el software</h2>
                            <p>${escapeHtml(state.swError)}</p>
                            <button id="btn-retry-sw" class="btn" style="margin-top: 8px;">Reintentar</button>
                        </div>
                    </div>
                </main>
            `;
        }

        const res = state.swResult;
        const items = res?.items || [];
        const toastHtml = state.swToast
            ? `
                <div class="junk-toast">
                    <span>${escapeHtml(state.swToast)}</span>
                    <button id="btn-dismiss-sw-toast" class="btn btn-ghost">✕</button>
                </div>
            `
            : '';

        if (items.length === 0) {
            return `
                <main class="main-content">
                    <div class="junk-container">
                        ${subTabsHtml}
                        ${toastHtml}
                        <div class="empty-state" style="height: 50vh;">
                            <h2>Tu software está al día</h2>
                            <p>No encontramos programas desactualizados mediante winget.</p>
                        </div>
                    </div>
                </main>
            `;
        }

        const rowsHtml = items
            .map((it) => {
                const isUpgrading = state.swUpgradingId === it.id;
                const tagCls = it.status === 'obsolete' ? 'obsolete' : '';
                return `
                    <div class="update-row">
                        <div class="update-left">
                            <div class="junk-cat-title-row">
                                <span class="junk-cat-title">${escapeHtml(it.name)}</span>
                                <span class="safety-tag ${tagCls}">${escapeHtml(it.statusLabel)}</span>
                            </div>
                            <span class="ver-arrow">${escapeHtml(it.currentVer)} → <strong>${escapeHtml(it.availableVer)}</strong> · ${escapeHtml(it.id)}</span>
                        </div>
                        <div class="update-right">
                            <button class="btn btn-upgrade-one" data-pkg-id="${escapeHtml(it.id)}" data-pkg-name="${escapeHtml(it.name)}" ${state.swUpgradingId ? 'disabled' : ''}>
                                ${isUpgrading ? 'Actualizando...' : 'Actualizar'}
                            </button>
                        </div>
                    </div>
                `;
            })
            .join('');

        return `
            <main class="main-content">
                <div class="junk-container">
                    ${subTabsHtml}
                    ${toastHtml}
                    <div class="junk-header">
                        <div>
                            <div class="junk-total-label">Software desactualizado</div>
                            <div class="junk-total-value">${res.totalOutdated} programas</div>
                            <div class="junk-total-sub">
                                ${
                                    res.veryObsoleteCount > 0
                                        ? `${res.veryObsoleteCount} muy obsoletos · `
                                        : 'Ninguno crítico · '
                                }${formatDuration(res.elapsedMs)}
                            </div>
                        </div>
                        <div class="junk-actions">
                            <button id="btn-upgrade-all" class="btn btn-primary" ${state.swUpgradingId ? 'disabled' : ''}>
                                ${state.swUpgradingId === '__all__' ? 'Actualizando todo...' : 'Actualizar todo'}
                            </button>
                        </div>
                    </div>
                    <div class="junk-list">${rowsHtml}</div>
                </div>
            </main>
        `;
    }

    // ---- DRIVERS SUBTAB ----
    if (state.drvScanning) {
        return `
            <main class="main-content">
                <div class="junk-container">
                    ${subTabsHtml}
                    <div class="empty-state" style="height: 55vh;">
                        <div class="spinner" style="width: 22px; height: 22px;"></div>
                        <h2>Auditando drivers instalados...</h2>
                        <p>Revisando versiones y antigüedad de los controladores de tu equipo.</p>
                    </div>
                </div>
            </main>
        `;
    }

    if (state.drvError) {
        return `
            <main class="main-content">
                <div class="junk-container">
                    ${subTabsHtml}
                    <div class="empty-state" style="height: 55vh;">
                        <h2>No se pudieron leer los drivers</h2>
                        <p>${escapeHtml(state.drvError)}</p>
                        <button id="btn-retry-drv" class="btn" style="margin-top: 8px;">Reintentar</button>
                    </div>
                </div>
            </main>
        `;
    }

    const res = state.drvResult;
    const rawGroups = res?.groups || [];
    const filteredGroups = rawGroups
        .map((g) => {
            const drivers = (g.drivers || []).filter((d) => {
                if (state.drvFilter === 'key') return d.isKeyDevice || d.updateAvailable;
                if (state.drvFilter === 'obsolete') return d.status === 'obsolete' || d.updateAvailable;
                return true;
            });
            return { ...g, drivers };
        })
        .filter((g) => g.drivers.length > 0);

    const updaters = state.hwResult?.updaters || [];
    const updatersBoxHtml =
        updaters.length > 0
            ? `
                <div class="wu-box">
                    <div class="wu-box-title">Herramientas oficiales de los fabricantes de tu hardware</div>
                    ${updaters
                        .map((u) => {
                            const isInst = state.installingVendorId === u.wingetId;
                            const actionHtml = u.wingetId
                                ? `
                                    <div style="display:flex; gap:6px; align-items:center; flex-shrink:0;">
                                        <button class="btn btn-install-vendor" data-vendor-id="${escapeHtml(u.wingetId)}" data-vendor-name="${escapeHtml(u.toolName)}" ${state.installingVendorId ? 'disabled' : ''}>
                                            ${isInst ? 'Instalando...' : 'Descargar e instalar'}
                                        </button>
                                        <button class="btn btn-ghost" data-url="${escapeHtml(u.officialUrl)}" title="Abrir portal web de ${escapeHtml(u.vendor)}">
                                            ${icons.external}
                                        </button>
                                    </div>
                                `
                                : `
                                    <button class="btn btn-ghost" data-url="${escapeHtml(u.officialUrl)}">
                                        Ir a ${escapeHtml(u.vendor)} ${icons.external}
                                    </button>
                                `;
                            return `
                                <div class="hw-subitem">
                                    <div style="min-width:0;">
                                        <div style="display:flex; align-items:center; gap:8px;">
                                            <span class="junk-cat-title">${escapeHtml(u.toolName)}</span>
                                            ${u.matchedFor ? `<span class="safety-tag">${escapeHtml(u.matchedFor)}</span>` : ''}
                                        </div>
                                        <div class="junk-cat-desc">${escapeHtml(u.description)}</div>
                                    </div>
                                    ${actionHtml}
                                </div>
                            `;
                        })
                        .join('')}
                </div>
            `
            : '';

    const unmatched = res?.unmatchedUpdates || [];
    const unmatchedBoxHtml =
        unmatched.length > 0
            ? `
                <div class="wu-box">
                    <div class="wu-box-title">Otras actualizaciones oficiales de hardware detectadas (${unmatched.length})</div>
                    ${unmatched
                        .map(
                            (u) => `
                            <div class="hw-subitem">
                                <div style="min-width:0;">
                                    <div class="junk-cat-title">${escapeHtml(u.title)}</div>
                                    <div class="junk-cat-desc">${escapeHtml(u.driverClass || 'Hardware')}${u.sizeBytes > 0 ? ` · ${formatBytes(u.sizeBytes)}` : ''}</div>
                                </div>
                                <button class="btn btn-primary btn-install-driver" data-update-ids="${escapeHtml(u.updateId)}" data-driver-label="${escapeHtml(u.title)}">
                                    Actualizar
                                </button>
                            </div>
                        `
                        )
                        .join('')}
                </div>
            `
            : '';

    const drvToastHtml = state.drvToast
        ? `
            <div class="junk-toast">
                <span>${escapeHtml(state.drvToast)}</span>
                <button id="btn-dismiss-drv-toast" class="btn btn-ghost">✕</button>
            </div>
        `
        : '';

    const groupsHtml =
        filteredGroups.length === 0
            ? `<div class="empty-state" style="height: 30vh;"><h2>Sin drivers en este filtro</h2><p>Prueba cambiar a "Todos" arriba.</p></div>`
            : filteredGroups
                  .map((g) => {
                      const expanded = state.drvExpanded.has(g.classId);
                      const groupUpdateIds = g.drivers.filter((d) => d.updateAvailable && d.updateId).map((d) => d.updateId);
                      const groupUpdateBtn =
                          groupUpdateIds.length > 0
                              ? `<button class="btn btn-primary btn-install-driver" data-update-ids="${escapeHtml(groupUpdateIds.join(','))}" data-driver-label="${escapeHtml(g.classLabel)}">Actualizar ${escapeHtml(g.classLabel)} (${groupUpdateIds.length})</button>`
                              : '';

                      const rowsHtml = expanded
                          ? `
                              <div class="junk-items-list">
                                  ${g.drivers
                                      .map((d) => {
                                          const tagCls = d.status === 'obsolete' ? 'obsolete' : d.status === 'aging' ? 'review' : '';
                                          const updateBtn =
                                              d.updateAvailable && d.updateId
                                                  ? `<button class="btn btn-primary btn-install-driver" data-update-ids="${escapeHtml(d.updateId)}" data-driver-label="${escapeHtml(d.deviceName)}" title="${escapeHtml(d.updateTitle)}">Actualizar</button>`
                                                  : '';
                                          const vendorBtn = d.vendorUrl
                                              ? `<button class="link-btn" data-url="${escapeHtml(d.vendorUrl)}" title="Portal oficial de ${escapeHtml(d.vendorLabel)}">${escapeHtml(d.vendorLabel)} ${icons.external}</button>`
                                              : '';
                                          return `
                                              <div class="junk-item-row">
                                                  <div class="junk-item-meta" style="flex:1; min-width:0;">
                                                      <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                                                          <span class="junk-item-name">${escapeHtml(d.deviceName)}</span>
                                                          ${d.updateAvailable ? '<span class="safety-tag review">Actualización lista</span>' : ''}
                                                          <span class="safety-tag ${tagCls}">${escapeHtml(d.statusLabel)}</span>
                                                      </div>
                                                      <span class="junk-item-sub">
                                                          ${escapeHtml(d.manufacturer || 'Fabricante')} · v${escapeHtml(d.version)} · ${escapeHtml(d.date)} (${escapeHtml(d.ageLabel)})${d.updateTitle ? ` · Nueva: ${escapeHtml(d.updateTitle)}` : ''}
                                                      </span>
                                                  </div>
                                                  <div class="junk-item-right">
                                                      ${updateBtn}
                                                      ${vendorBtn}
                                                  </div>
                                              </div>
                                          `;
                                      })
                                      .join('')}
                              </div>
                          `
                          : '';

                      return `
                          <section class="junk-category ${expanded ? 'expanded' : ''}">
                              <div class="junk-cat-header" data-toggle-drv-group="${escapeHtml(g.classId)}">
                                  <div class="junk-cat-left">
                                      <div class="junk-cat-info">
                                          <div class="junk-cat-title-row">
                                              <span class="junk-cat-title">${escapeHtml(g.classLabel)}</span>
                                              <span class="safety-tag">${g.drivers.length} disp.</span>
                                              ${groupUpdateIds.length > 0 ? `<span class="safety-tag review">${groupUpdateIds.length} actualización</span>` : ''}
                                              ${g.obsoleteCount > 0 ? `<span class="safety-tag obsolete">${g.obsoleteCount} obsoletos</span>` : ''}
                                          </div>
                                      </div>
                                  </div>
                                  <div class="junk-cat-right">
                                      ${groupUpdateBtn}
                                      <span class="junk-chevron">${icons.chevron}</span>
                                  </div>
                              </div>
                              ${rowsHtml}
                          </section>
                      `;
                  })
                  .join('');

    const pendingTotal = res?.pendingUpdates || 0;

    return `
        <main class="main-content">
            <div class="junk-container">
                ${subTabsHtml}
                ${drvToastHtml}
                <div class="junk-header">
                    <div>
                        <div class="junk-total-label">Actualización automática por hardware</div>
                        <div class="junk-total-value">${
                            pendingTotal > 0 ? `${pendingTotal} actualizaciones listas` : 'Drivers firmados al día'
                        }</div>
                        <div class="junk-total-sub">${res?.totalDrivers || 0} controladores analizados · ${res?.veryObsoleteCount || 0} muy obsoletos (+3 años)${
                            state.drvCheckingOnline ? ' · Buscando actualizaciones online...' : ''
                        }</div>
                    </div>
                    ${
                        pendingTotal > 0
                            ? `
                                <div class="junk-actions">
                                    <button id="btn-install-all-drivers" class="btn btn-primary">
                                        Actualizar todo (${pendingTotal})
                                    </button>
                                </div>
                            `
                            : ''
                    }
                </div>
                ${unmatchedBoxHtml}
                <div class="junk-list">${groupsHtml}</div>
                ${updatersBoxHtml}
            </div>
        </main>
    `;
}

function renderHardwareMain() {
    const hwSubTabsHtml = `
        <div class="subtabs-row">
            <div class="subtabs">
                <button class="filter-pill ${state.hwSubTab === 'specs' ? 'active' : ''}" data-hw-subtab="specs">Especificaciones</button>
                <button class="filter-pill ${state.hwSubTab === 'processes' ? 'active' : ''}" data-hw-subtab="processes">Procesos en vivo</button>
            </div>
            ${
                state.hwSubTab === 'processes'
                    ? `
                        <div class="subtabs">
                            <input id="proc-search-input" class="search-input" type="text" placeholder="Filtrar proceso..." value="${escapeHtml(state.procQuery)}" />
                            <button id="btn-toggle-proc-auto" class="filter-pill ${state.procAutoRefresh ? 'active' : ''}">Auto (3s)</button>
                        </div>
                    `
                    : ''
            }
        </div>
    `;

    // ---- LIVE PROCESSES SUBTAB ----
    if (state.hwSubTab === 'processes') {
        if (state.procLoading && !state.procResult) {
            return `
                <main class="main-content">
                    <div class="junk-container">
                        ${hwSubTabsHtml}
                        <div class="empty-state" style="height: 50vh;">
                            <div class="spinner" style="width: 22px; height: 22px;"></div>
                            <h2>Leyendo procesos en vivo...</h2>
                        </div>
                    </div>
                </main>
            `;
        }
        if (state.procError) {
            return `
                <main class="main-content">
                    <div class="junk-container">
                        ${hwSubTabsHtml}
                        <div class="empty-state" style="height: 50vh;">
                            <h2>No se pudieron leer los procesos</h2>
                            <p>${escapeHtml(state.procError)}</p>
                        </div>
                    </div>
                </main>
            `;
        }
        const pr = state.procResult;
        const ramPct = pr && pr.totalRamBytes > 0 ? Math.round((pr.usedRamBytes / pr.totalRamBytes) * 100) : 0;
        const q = state.procQuery.trim().toLowerCase();
        const procs = (pr?.items || []).filter((p) => !q || p.name.toLowerCase().includes(q));
        const pToast = state.procToast
            ? `<div class="junk-toast"><span>${escapeHtml(state.procToast)}</span><button id="btn-dismiss-proc-toast" class="btn btn-ghost">✕</button></div>`
            : '';

        const pRows = procs
            .map(
                (p) => `
                <div class="update-row">
                    <div class="update-left">
                        <div class="junk-cat-title-row">
                            <span class="junk-cat-title">${escapeHtml(p.name)}</span>
                            <span class="safety-tag">PID ${p.pid}</span>
                        </div>
                        <span class="junk-cat-desc" title="${escapeHtml(p.path || '')}">${escapeHtml(p.path || 'Proceso de Windows')} · CPU ${p.cpuSeconds}s</span>
                    </div>
                    <div class="update-right">
                        <span class="junk-item-size">${formatBytes(p.memoryBytes)}</span>
                        <button class="btn btn-danger btn-kill-proc" data-pid="${p.pid}" data-proc-name="${escapeHtml(p.name)}">Finalizar</button>
                    </div>
                </div>
            `
            )
            .join('');

        return `
            <main class="main-content">
                <div class="junk-container">
                    ${hwSubTabsHtml}
                    ${pToast}
                    <div class="junk-header">
                        <div>
                            <div class="junk-total-label">Consumo en tiempo real · ${pr?.totalProcesses || 0} procesos</div>
                            <div class="junk-total-value">CPU ${pr?.cpuPercent || 0}% · RAM ${ramPct}%</div>
                            <div class="junk-total-sub">${formatBytes(pr?.usedRamBytes || 0)} de ${formatBytes(pr?.totalRamBytes || 0)} en uso</div>
                        </div>
                    </div>
                    <div class="junk-list">${pRows}</div>
                </div>
            </main>
        `;
    }

    if (state.hwLoading) {
        return `
            <main class="main-content">
                <div class="junk-container">
                    ${hwSubTabsHtml}
                    <div class="empty-state" style="height: 50vh;">
                        <div class="spinner" style="width: 22px; height: 22px;"></div>
                        <h2>Leyendo hardware en detalle...</h2>
                        <p>Consultando CPU, caché, GPU, VRAM real, módulos RAM, placa madre, BIOS, discos, red y audio.</p>
                    </div>
                </div>
            </main>
        `;
    }

    if (state.hwError) {
        return `
            <main class="main-content">
                <div class="empty-state">
                    <h2>No se pudo leer el hardware</h2>
                    <p>${escapeHtml(state.hwError)}</p>
                    <button id="btn-retry-hw" class="btn" style="margin-top: 8px;">Reintentar</button>
                </div>
            </main>
        `;
    }

    const h = state.hwResult;
    if (!h) {
        return `<main class="main-content"><div class="empty-state"><h2>Sin datos</h2></div></main>`;
    }

    const linkBtn = (url, label) =>
        url ? `<button class="link-btn" data-url="${escapeHtml(url)}">${escapeHtml(label || 'Fabricante')} ${icons.external}</button>` : '';

    const gpusHtml = (h.gpus || [])
        .map(
            (g) => `
            <div class="hw-subitem">
                <div>
                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                        <span class="hw-card-value">${escapeHtml(g.name)}</span>
                        ${g.tempC > 0 ? `<span class="safety-tag ${g.tempC >= 80 ? 'obsolete' : ''}">${g.tempC} °C</span>` : ''}
                    </div>
                    <div class="hw-card-meta">
                        ${g.adapterRam > 0 ? `${formatBytes(g.adapterRam)} VRAM` : 'VRAM compartida'}${g.resolution ? ` · ${escapeHtml(g.resolution)}` : ''}${g.refreshRate > 0 ? ` @ ${g.refreshRate} Hz` : ''}
                    </div>
                    <div class="hw-card-meta" style="color: var(--text-muted);">
                        ${g.processor ? `${escapeHtml(g.processor)} · ` : ''}Driver v${escapeHtml(g.driverVersion || '—')}${g.driverDate ? ` (${escapeHtml(g.driverDate)})` : ''}
                    </div>
                </div>
                ${linkBtn(g.vendorUrl, g.vendorLabel)}
            </div>
        `
        )
        .join('');

    const ramUsedPct = h.totalRam > 0 ? Math.min(100, Math.round((h.usedRam / h.totalRam) * 100)) : 0;
    const ramHtml = (h.ramSticks || [])
        .map(
            (r, i) => `
            <div class="hw-subitem">
                <div>
                    <div class="hw-card-value">
                        ${formatBytes(r.capacity)}${r.memType ? ` ${escapeHtml(r.memType)}` : ''}${r.speedMHz > 0 ? ` · ${r.speedMHz} MHz` : ''}
                    </div>
                    <div class="hw-card-meta">
                        ${r.slot ? `${escapeHtml(r.slot)}` : `Módulo ${i + 1}`}${r.manufacturer ? ` · ${escapeHtml(r.manufacturer)}` : ''}${r.voltageMV > 0 ? ` · ${(r.voltageMV / 1000).toFixed(2)}V` : ''}${r.partNumber ? ` · ${escapeHtml(r.partNumber)}` : ''}
                    </div>
                </div>
            </div>
        `
        )
        .join('');

    const disksHtml = (h.disks || [])
        .map(
            (d) => {
                const smartMeta = [
                    d.tempC > 0 ? `${d.tempC} °C` : '',
                    d.wearPercent > 0 ? `Desgaste ${d.wearPercent}%` : '',
                    d.powerOnHours > 0 ? `${formatNumber(d.powerOnHours)} h` : '',
                ]
                    .filter(Boolean)
                    .join(' · ');
                return `
            <div class="hw-subitem">
                <div style="min-width:0;">
                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                        <span class="hw-card-value">${escapeHtml(d.model)}</span>
                        ${d.healthStatus ? `<span class="safety-tag">${escapeHtml(d.healthStatus)}</span>` : ''}
                        ${d.tempC > 0 ? `<span class="safety-tag ${d.tempC >= 55 ? 'review' : ''}">${d.tempC} °C</span>` : ''}
                    </div>
                    <div class="hw-card-meta">
                        ${escapeHtml(d.interfaceType || 'Disco')}${d.mediaType ? ` · ${escapeHtml(d.mediaType)}` : ''}${smartMeta ? ` · ${smartMeta}` : ''}${d.firmware ? ` · FW ${escapeHtml(d.firmware)}` : ''}
                    </div>
                </div>
                <span class="junk-item-size" style="flex-shrink:0;">${formatBytes(d.size)}</span>
            </div>
        `;
            }
        )
        .join('');

    const netHtml = (h.network || [])
        .map(
            (n) => `
            <div class="hw-subitem">
                <div style="min-width:0;">
                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                        <span class="hw-card-value">${escapeHtml(n.name)}</span>
                        <span class="safety-tag">${escapeHtml(n.status || '—')}</span>
                    </div>
                    <div class="hw-card-meta">
                        ${escapeHtml(n.manufacturer || '')}${n.ipv4 ? ` · IP ${escapeHtml(n.ipv4)}` : ''}${n.speedMbps > 0 ? ` · ${n.speedMbps >= 1000 ? (n.speedMbps / 1000).toFixed(1) + ' Gbps' : n.speedMbps + ' Mbps'}` : ''}${n.macAddress ? ` · MAC ${escapeHtml(n.macAddress)}` : ''}
                    </div>
                </div>
                ${linkBtn(n.vendorUrl, n.vendorLabel)}
            </div>
        `
        )
        .join('');

    const audioHtml = (h.audio || [])
        .map(
            (a) => `
            <div class="hw-subitem">
                <div>
                    <div class="hw-card-value">${escapeHtml(a.name)}</div>
                    <div class="hw-card-meta">${escapeHtml(a.manufacturer || '')}${a.status ? ` · ${escapeHtml(a.status)}` : ''}</div>
                </div>
            </div>
        `
        )
        .join('');

    const clockMax = h.cpu?.maxClockMHz ? `${(h.cpu.maxClockMHz / 1000).toFixed(2)} GHz máx` : '';
    const clockCur = h.cpu?.currentClockMHz ? `${(h.cpu.currentClockMHz / 1000).toFixed(2)} GHz actual` : '';
    const cacheStr = [
        h.cpu?.l2CacheKB > 0 ? `L2: ${(h.cpu.l2CacheKB / 1024).toFixed(1)} MB` : '',
        h.cpu?.l3CacheKB > 0 ? `L3: ${(h.cpu.l3CacheKB / 1024).toFixed(1)} MB` : '',
    ]
        .filter(Boolean)
        .join(' · ');

    return `
        <main class="main-content">
            <div class="junk-container">
                ${hwSubTabsHtml}
                <div class="junk-header">
                    <div>
                        <div class="junk-total-label">Mi equipo · ${escapeHtml(h.computerName)}${h.systemSerial ? ` · S/N ${escapeHtml(h.systemSerial)}` : ''}</div>
                        <div class="junk-total-value">${escapeHtml(h.systemVendor)} ${escapeHtml(h.systemModel)}</div>
                        <div class="junk-total-sub">
                            ${escapeHtml(h.osName)} (Build ${escapeHtml(h.osBuild || h.osVersion)}, ${escapeHtml(h.osArch)})${h.uptimeLabel ? ` · Encendido ${escapeHtml(h.uptimeLabel)}` : ''}${
                                h.battery?.present
                                    ? ` · Batería ${h.battery.chargePercent}% (${escapeHtml(h.battery.status)})${h.battery.healthPercent > 0 ? ` · Salud ${h.battery.healthPercent}%` : ''}`
                                    : ''
                            }
                        </div>
                    </div>
                    <div class="junk-actions">
                        ${linkBtn(h.systemUrl, 'Soporte oficial')}
                        <button id="btn-export-hw" class="btn btn-ghost">Exportar TXT</button>
                        <button id="btn-copy-hw" class="btn">${state.hwCopied ? 'Copiado ✓' : 'Copiar resumen'}</button>
                    </div>
                </div>

                <div class="hw-grid">
                    <div class="hw-card">
                        <div class="hw-card-top">
                            <span class="hw-card-label">Procesador (CPU)</span>
                            ${linkBtn(h.cpu?.vendorUrl, h.cpu?.vendorLabel)}
                        </div>
                        <div class="hw-card-value">${escapeHtml(h.cpu?.name || '—')}</div>
                        <div class="hw-card-meta">
                            ${h.cpu?.cores || 0} núcleos · ${h.cpu?.threads || 0} hilos${h.cpu?.socket ? ` · Socket ${escapeHtml(h.cpu.socket)}` : ''}
                        </div>
                        <div class="hw-card-meta" style="color: var(--text-muted);">
                            ${[clockCur, clockMax, cacheStr, h.cpu?.loadPercent >= 0 ? `Uso: ${h.cpu.loadPercent}%` : ''].filter(Boolean).join(' · ')}
                        </div>
                    </div>

                    <div class="hw-card">
                        <div class="hw-card-top">
                            <span class="hw-card-label">Placa madre y BIOS</span>
                            ${linkBtn(h.motherboard?.vendorUrl, h.motherboard?.vendorLabel)}
                        </div>
                        <div class="hw-card-value">${escapeHtml(h.motherboard?.manufacturer)} ${escapeHtml(h.motherboard?.product)}</div>
                        <div class="hw-card-meta">
                            BIOS ${escapeHtml(h.motherboard?.biosVersion || '—')}${h.motherboard?.biosDate ? ` (${escapeHtml(h.motherboard.biosDate)})` : ''}${h.motherboard?.biosVendor ? ` · ${escapeHtml(h.motherboard.biosVendor)}` : ''}
                        </div>
                        <div class="hw-card-meta" style="color: var(--text-muted);">
                            ${[h.motherboard?.version ? `Rev ${h.motherboard.version}` : '', h.motherboard?.serial ? `S/N ${h.motherboard.serial}` : ''].filter(Boolean).join(' · ') || '—'}
                        </div>
                    </div>

                    <div class="hw-card full">
                        <div class="hw-card-top">
                            <span class="hw-card-label">Gráficos (GPU)</span>
                        </div>
                        <div class="hw-sublist">${gpusHtml || '<div class="hw-card-meta">No detectado</div>'}</div>
                    </div>

                    <div class="hw-card full">
                        <div class="hw-card-top">
                            <span class="hw-card-label">Memoria RAM · ${formatBytes(h.totalRam)}${h.ramSlots > 0 ? ` (${(h.ramSticks || []).length}/${h.ramSlots} slots)` : ''}</span>
                            <span class="hw-card-meta">${formatBytes(h.usedRam)} usados (${ramUsedPct}%) · ${formatBytes(h.freeRam)} libres</span>
                        </div>
                        <div class="weight-bar-track" style="margin: 2px 0 4px;">
                            <div class="weight-bar-fill ${barLevelClass(ramUsedPct)}" style="width: ${ramUsedPct}%"></div>
                        </div>
                        <div class="hw-sublist">${ramHtml || '<div class="hw-card-meta">Sin detalle de módulos</div>'}</div>
                    </div>

                    <div class="hw-card full">
                        <div class="hw-card-top">
                            <span class="hw-card-label">Almacenamiento físico</span>
                        </div>
                        <div class="hw-sublist">${disksHtml || '<div class="hw-card-meta">No detectado</div>'}</div>
                    </div>

                    <div class="hw-card">
                        <div class="hw-card-top">
                            <span class="hw-card-label">Red (Wi-Fi / Ethernet)</span>
                        </div>
                        <div class="hw-sublist">${netHtml || '<div class="hw-card-meta">No detectado</div>'}</div>
                    </div>

                    <div class="hw-card">
                        <div class="hw-card-top">
                            <span class="hw-card-label">Audio</span>
                        </div>
                        <div class="hw-sublist">${audioHtml || '<div class="hw-card-meta">No detectado</div>'}</div>
                    </div>
                </div>
            </div>
        </main>
    `;
}

function renderAppsMain() {
    const subTabsHtml = `
        <div class="subtabs-row">
            <div class="subtabs">
                <button class="filter-pill ${state.appsSubTab === 'installed' ? 'active' : ''}" data-apps-subtab="installed">Instalados</button>
                <button class="filter-pill ${state.appsSubTab === 'startup' ? 'active' : ''}" data-apps-subtab="startup">Inicio de Windows</button>
            </div>
        </div>
    `;

    // ---- STARTUP MANAGER SUBTAB ----
    if (state.appsSubTab === 'startup') {
        if (state.startupLoading) {
            return `
                <main class="main-content">
                    <div class="junk-container">
                        ${subTabsHtml}
                        <div class="empty-state" style="height: 50vh;">
                            <div class="spinner" style="width: 22px; height: 22px;"></div>
                            <h2>Leyendo programas al inicio...</h2>
                            <p>Consultando las claves de arranque de Windows.</p>
                        </div>
                    </div>
                </main>
            `;
        }

        if (state.startupError) {
            return `
                <main class="main-content">
                    <div class="junk-container">
                        ${subTabsHtml}
                        <div class="empty-state" style="height: 50vh;">
                            <h2>No se pudo leer el inicio de Windows</h2>
                            <p>${escapeHtml(state.startupError)}</p>
                            <button id="btn-retry-startup" class="btn" style="margin-top: 8px;">Reintentar</button>
                        </div>
                    </div>
                </main>
            `;
        }

        const sRes = state.startupResult;
        const sItems = sRes?.items || [];
        const sToastHtml = state.startupToast
            ? `
                <div class="junk-toast">
                    <span>${escapeHtml(state.startupToast)}</span>
                    <button id="btn-dismiss-startup-toast" class="btn btn-ghost">✕</button>
                </div>
            `
            : '';

        const sRowsHtml =
            sItems.length === 0
                ? `<div class="empty-state" style="height: 35vh;"><h2>Sin programas al inicio</h2><p>No hay aplicaciones configuradas para arrancar con Windows.</p></div>`
                : sItems
                      .map((it) => {
                          const initial = (it.name || '?').trim().charAt(0).toUpperCase();
                          const iconHtml = it.icon
                              ? `<img class="app-icon-img" src="${it.icon}" alt="" loading="lazy" />`
                              : `<span class="app-icon-fallback">${escapeHtml(initial)}</span>`;
                          const scopeLabel = it.scope === 'HKLM' ? 'Sistema' : 'Usuario';
                          return `
                              <div class="update-row">
                                  <div class="app-row-identity">
                                      <div class="app-icon-box">${iconHtml}</div>
                                      <div class="update-left">
                                          <div class="junk-cat-title-row">
                                              <span class="junk-cat-title">${escapeHtml(it.name)}</span>
                                              <span class="safety-tag">${scopeLabel}</span>
                                          </div>
                                          <span class="junk-cat-desc" title="${escapeHtml(it.command)}">${escapeHtml(it.command)}</span>
                                      </div>
                                  </div>
                                  <div class="update-right">
                                      <span class="junk-cat-desc">${it.enabled ? 'Activo' : 'Desactivado'}</span>
                                      <label class="switch" title="${it.enabled ? 'Desactivar al iniciar Windows' : 'Activar al iniciar Windows'}">
                                          <input type="checkbox" class="startup-toggle-cb" data-st-name="${escapeHtml(it.name)}" data-st-scope="${escapeHtml(it.scope)}" ${it.enabled ? 'checked' : ''} />
                                          <span class="switch-slider"></span>
                                      </label>
                                  </div>
                              </div>
                          `;
                      })
                      .join('');

        return `
            <main class="main-content">
                <div class="junk-container">
                    ${subTabsHtml}
                    ${sToastHtml}
                    <div class="junk-header">
                        <div>
                            <div class="junk-total-label">Inicio de Windows</div>
                            <div class="junk-total-value">${sRes?.enabledCount || 0} activos</div>
                            <div class="junk-total-sub">${sRes?.totalCount || 0} aplicaciones registradas al arranque · Desactiva las que no necesites para acelerar el encendido.</div>
                        </div>
                    </div>
                    <div class="junk-list">${sRowsHtml}</div>
                </div>
            </main>
        `;
    }

    // ---- INSTALLED APPS (UNINSTALLER) SUBTAB ----
    if (state.appsLoading) {
        return `
            <main class="main-content">
                <div class="junk-container">
                    ${subTabsHtml}
                    <div class="empty-state" style="height: 50vh;">
                        <div class="spinner" style="width: 22px; height: 22px;"></div>
                        <h2>Leyendo programas instalados...</h2>
                        <p>Consultando el registro de aplicaciones de Windows.</p>
                    </div>
                </div>
            </main>
        `;
    }

    if (state.appsError) {
        return `
            <main class="main-content">
                <div class="junk-container">
                    ${subTabsHtml}
                    <div class="empty-state" style="height: 50vh;">
                        <h2>No se pudieron listar los programas</h2>
                        <p>${escapeHtml(state.appsError)}</p>
                        <button id="btn-retry-apps" class="btn" style="margin-top: 8px;">Reintentar</button>
                    </div>
                </div>
            </main>
        `;
    }

    const res = state.appsResult;
    const filtered = getFilteredApps();

    const toastHtml = state.appsToast
        ? `
            <div class="junk-toast">
                <span>${escapeHtml(state.appsToast)}</span>
                <button id="btn-dismiss-apps-toast" class="btn btn-ghost">✕</button>
            </div>
        `
        : '';

    const leftoversTotal = (state.leftoversItems || []).reduce((acc, it) => acc + (it.size || 0), 0);
    const leftoversBoxHtml =
        state.leftoversItems && state.leftoversItems.length > 0
            ? `
                <div class="wu-box">
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;">
                        <div class="wu-box-title">Residuos encontrados tras desinstalar ${escapeHtml(state.leftoversAppName)} (${formatBytes(leftoversTotal)})</div>
                        <div style="display:flex; gap:6px;">
                            <button id="btn-dismiss-leftovers" class="btn btn-ghost">Ignorar</button>
                            <button id="btn-clean-leftovers" class="btn btn-primary">Enviar a Papelera (${formatBytes(leftoversTotal)})</button>
                        </div>
                    </div>
                    ${state.leftoversItems
                        .map(
                            (it) => `
                            <div class="hw-subitem">
                                <div style="min-width:0;">
                                    <div class="junk-item-name">${escapeHtml(it.name)}</div>
                                    <div class="junk-item-sub" title="${escapeHtml(it.path)}">${escapeHtml(it.reason)} · ${escapeHtml(it.path)}</div>
                                </div>
                                <span class="junk-item-size">${formatBytes(it.size)}</span>
                            </div>
                        `
                        )
                        .join('')}
                </div>
            `
            : '';

    const rowsHtml =
        filtered.length === 0
            ? `<div class="empty-state" style="height: 35vh;"><h2>Sin resultados</h2><p>Ningún programa coincide con tu búsqueda.</p></div>`
            : filtered
                  .map((a) => {
                      const folderBtn = a.installLocation
                          ? `<button class="explorer-btn" style="opacity:0.6;" data-open="${escapeHtml(a.installLocation)}" title="Abrir carpeta de instalación">${icons.external}</button>`
                          : '';
                      const meta = [a.publisher, a.version ? `v${a.version}` : '', a.installDate].filter(Boolean).join(' · ');
                      const initial = (a.name || '?').trim().charAt(0).toUpperCase();
                      const iconHtml = a.icon
                          ? `<img class="app-icon-img" src="${a.icon}" alt="" loading="lazy" />`
                          : `<span class="app-icon-fallback">${escapeHtml(initial)}</span>`;
                      const isUninstalling = state.appsUninstallingId === a.id;
                      return `
                          <div class="update-row">
                              <div class="app-row-identity">
                                  <div class="app-icon-box">${iconHtml}</div>
                                  <div class="update-left">
                                      <div class="junk-cat-title-row">
                                          <span class="junk-cat-title">${escapeHtml(a.name)}</span>
                                      </div>
                                      <span class="junk-cat-desc">${escapeHtml(meta || '—')}</span>
                                  </div>
                              </div>
                              <div class="update-right">
                                  <span class="junk-item-size">${a.sizeBytes > 0 ? formatBytes(a.sizeBytes) : '—'}</span>
                                  ${folderBtn}
                                  <button class="btn btn-danger btn-uninstall-app" data-app-id="${escapeHtml(a.id)}" ${state.appsUninstallingId ? 'disabled' : ''}>
                                      ${isUninstalling ? 'Desinstalando...' : 'Desinstalar'}
                                  </button>
                              </div>
                          </div>
                      `;
                  })
                  .join('');

    const modalHtml = state.appConfirmTarget
        ? `
            <div class="modal-backdrop">
                <div class="modal-card">
                    <h3>Desinstalar programa automáticamente</h3>
                    <p>
                        <strong>${escapeHtml(state.appConfirmTarget.name)}</strong> se desinstalará en segundo plano de forma automática y luego buscaremos carpetas residuales en AppData.
                    </p>
                    <div class="modal-actions">
                        <button id="btn-cancel-uninstall" class="btn btn-ghost">Cancelar</button>
                        <button id="btn-confirm-uninstall" class="btn btn-danger">Desinstalar</button>
                    </div>
                </div>
            </div>
        `
        : '';

    return `
        <main class="main-content">
            <div class="junk-container">
                ${subTabsHtml}
                ${toastHtml}
                ${leftoversBoxHtml}
                <div class="junk-header">
                    <div>
                        <div class="junk-total-label">Desinstalador de programas</div>
                        <div class="junk-total-value">${res?.totalCount || 0} programas</div>
                        <div class="junk-total-sub">${formatBytes(res?.totalSizeBytes || 0)} estimados · Mostrando ${filtered.length}</div>
                    </div>
                    <div class="junk-actions">
                        <input id="apps-search-input" class="search-input" type="text" placeholder="Buscar programa..." value="${escapeHtml(state.appsQuery)}" />
                        <div class="subtabs">
                            <button class="filter-pill ${state.appsSort === 'size' ? 'active' : ''}" data-apps-sort="size">Por peso</button>
                            <button class="filter-pill ${state.appsSort === 'name' ? 'active' : ''}" data-apps-sort="name">A–Z</button>
                            <button class="filter-pill ${state.appsSort === 'date' ? 'active' : ''}" data-apps-sort="date">Recientes</button>
                            <button id="btn-export-apps" class="btn btn-ghost" title="Exportar lista de programas a CSV">CSV</button>
                        </div>
                    </div>
                </div>
                <div class="junk-list">${rowsHtml}</div>
            </div>
            ${modalHtml}
        </main>
    `;
}

function render() {
    const app = document.querySelector('#app');
    const activeEl = document.activeElement;
    const activeInputId =
        activeEl && (activeEl.id === 'search-input' || activeEl.id === 'apps-search-input' || activeEl.id === 'proc-search-input')
            ? activeEl.id
            : '';
    const selStart = activeInputId ? activeEl.selectionStart : 0;
    const selEnd = activeInputId ? activeEl.selectionEnd : 0;

    let bodyHtml = '';
    if (state.activeTab === 'disks') bodyHtml = renderDisksMain();
    else if (state.activeTab === 'duplicates') bodyHtml = renderDuplicatesMain();
    else if (state.activeTab === 'junk') bodyHtml = renderJunkMain();
    else if (state.activeTab === 'apps') bodyHtml = renderAppsMain();
    else if (state.activeTab === 'updates') bodyHtml = renderUpdatesMain();
    else bodyHtml = renderHardwareMain();

    app.innerHTML = `
        ${renderTopbar()}
        ${renderScanBanner()}
        ${renderNavBar()}
        ${bodyHtml}
    `;

    bindEvents();

    document.querySelectorAll('.junk-cat-cb').forEach((cb) => {
        cb.indeterminate = cb.dataset.indeterminate === '1';
    });

    if (activeInputId) {
        const input = document.getElementById(activeInputId);
        if (input) {
            input.focus();
            input.setSelectionRange(selStart, selEnd);
        }
    }
}

function bindEvents() {
    document.querySelectorAll('.mode-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
            const next = btn.dataset.tab;
            if (next === state.activeTab) return;
            state.activeTab = next;
            state.contextMenu = null;
            syncProcTimer();
            if (next === 'junk' && !state.junkResult && !state.junkScanning) {
                runJunkScan();
            } else if (next === 'apps' && !state.appsResult && !state.appsLoading) {
                runAppsCheck();
            } else if (next === 'duplicates' && state.view && !state.dupResult && !state.dupScanning && !state.scanning) {
                runDuplicatesScan();
            } else if (next === 'updates') {
                if (state.updatesSubTab === 'software' && !state.swResult && !state.swScanning) {
                    runSoftwareCheck();
                } else if (state.updatesSubTab === 'drivers' && !state.drvResult && !state.drvScanning) {
                    runDriversCheck();
                } else {
                    render();
                }
            } else if (next === 'hardware') {
                if (state.hwSubTab === 'processes' && !state.procResult && !state.procLoading) {
                    runProcessesCheck();
                } else if (state.hwSubTab === 'specs' && !state.hwResult && !state.hwLoading) {
                    runHardwareCheck();
                } else {
                    render();
                }
            } else {
                render();
            }
        });
    });

    const themeBtn = document.getElementById('btn-toggle-theme');
    if (themeBtn) {
        themeBtn.addEventListener('click', () => {
            state.theme = state.theme === 'light' ? 'dark' : 'light';
            applyTheme();
            render();
        });
    }

    document.querySelectorAll('.drive-pill').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!state.scanning) beginScan(btn.dataset.drive);
        });
    });

    const pickBtn = document.getElementById('btn-pick-folder');
    if (pickBtn) pickBtn.addEventListener('click', pickCustomFolder);

    const rescanBtn = document.getElementById('btn-rescan');
    if (rescanBtn) rescanBtn.addEventListener('click', () => beginScan(state.selectedRoot));

    const cancelBtn = document.getElementById('btn-cancel-scan');
    if (cancelBtn) cancelBtn.addEventListener('click', () => CancelScan());

    const upBtn = document.getElementById('btn-up');
    if (upBtn) {
        upBtn.addEventListener('click', () => {
            if (state.view && state.view.parentPath) navigateToFolder(state.view.parentPath);
        });
    }

    document.querySelectorAll('.crumb').forEach((btn) => {
        btn.addEventListener('click', () => navigateToFolder(btn.dataset.nav));
    });

    const searchInput = document.getElementById('search-input');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            state.searchQuery = e.target.value;
            state.visibleLimit = PAGE_SIZE;
            render();
        });
    }

    document.querySelectorAll('[data-disk-mode]').forEach((btn) => {
        btn.addEventListener('click', () => setDiskMode(btn.dataset.diskMode));
    });

    const exportDiskBtn = document.getElementById('btn-export-disk');
    if (exportDiskBtn) exportDiskBtn.addEventListener('click', exportDiskCSV);

    const dismissDiskToast = document.getElementById('btn-dismiss-disk-toast');
    if (dismissDiskToast) {
        dismissDiskToast.addEventListener('click', () => {
            state.diskToast = '';
            render();
        });
    }

    const trashEmptyBtn = document.getElementById('btn-trash-empty-dirs');
    if (trashEmptyBtn) trashEmptyBtn.addEventListener('click', trashAllEmptyDirs);

    // Right-click context menu on any disk table row
    document.querySelectorAll('.item-row').forEach((row) => {
        row.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            state.contextMenu = {
                x: e.clientX,
                y: e.clientY,
                path: row.dataset.path,
                name: row.dataset.name || row.dataset.path,
                isDir: row.dataset.isdir === '1',
            };
            render();
        });
    });

    document.querySelectorAll('[data-ctx-act]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const ctx = state.contextMenu;
            if (!ctx) return;
            const act = btn.dataset.ctxAct;
            state.contextMenu = null;
            if (act === 'explorer') {
                OpenInExplorer(ctx.path).catch((err) => console.error(err));
                render();
            } else if (act === 'copy') {
                navigator.clipboard.writeText(ctx.path).then(() => {
                    state.diskToast = `Ruta copiada: ${ctx.path}`;
                    render();
                });
            } else if (act === 'terminal') {
                OpenTerminalAt(ctx.path).catch((err) => console.error(err));
                render();
            } else if (act === 'trash') {
                trashSingleItem(ctx.path, ctx.name);
            }
        });
    });

    const toggleDirsBtn = document.getElementById('btn-toggle-dirs');
    if (toggleDirsBtn) {
        toggleDirsBtn.addEventListener('click', () => {
            state.onlyFolders = !state.onlyFolders;
            state.visibleLimit = PAGE_SIZE;
            render();
        });
    }

    document.querySelectorAll('.item-row.is-dir').forEach((row) => {
        row.addEventListener('click', (e) => {
            if (e.target.closest('.explorer-btn')) return;
            navigateToFolder(row.dataset.path);
        });
    });

    document.querySelectorAll('.explorer-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            OpenInExplorer(btn.dataset.open).catch((err) => console.error(err));
        });
    });

    const loadMoreBtn = document.getElementById('btn-load-more');
    if (loadMoreBtn) {
        loadMoreBtn.addEventListener('click', () => {
            state.visibleLimit += PAGE_SIZE;
            render();
        });
    }

    // Duplicates events
    const rescanDupsBtn = document.getElementById('btn-rescan-dups');
    if (rescanDupsBtn) rescanDupsBtn.addEventListener('click', runDuplicatesScan);

    const retryDupsBtn = document.getElementById('btn-retry-dups');
    if (retryDupsBtn) retryDupsBtn.addEventListener('click', runDuplicatesScan);

    const dismissDupToast = document.getElementById('btn-dismiss-dup-toast');
    if (dismissDupToast) {
        dismissDupToast.addEventListener('click', () => {
            state.dupLastClean = null;
            render();
        });
    }

    const keepOneBtn = document.getElementById('btn-keep-one');
    if (keepOneBtn) keepOneBtn.addEventListener('click', selectKeepOnePerGroup);

    const openDupModal = document.getElementById('btn-open-dup-modal');
    if (openDupModal) {
        openDupModal.addEventListener('click', () => {
            state.showDupConfirm = true;
            render();
        });
    }

    const cancelDupClean = document.getElementById('btn-cancel-dup-clean');
    if (cancelDupClean) {
        cancelDupClean.addEventListener('click', () => {
            state.showDupConfirm = false;
            render();
        });
    }

    const confirmDupClean = document.getElementById('btn-confirm-dup-clean');
    if (confirmDupClean) confirmDupClean.addEventListener('click', executeDupTrash);

    const loadMoreDups = document.getElementById('btn-load-more-dups');
    if (loadMoreDups) {
        loadMoreDups.addEventListener('click', () => {
            state.dupVisibleLimit += DUP_PAGE_SIZE;
            render();
        });
    }

    document.querySelectorAll('[data-toggle-dup]').forEach((hdr) => {
        hdr.addEventListener('click', () => {
            const id = hdr.dataset.toggleDup;
            if (state.dupExpanded.has(id)) state.dupExpanded.delete(id);
            else state.dupExpanded.add(id);
            render();
        });
    });

    document.querySelectorAll('.dup-file-cb').forEach((cb) => {
        cb.addEventListener('change', () => {
            const p = cb.dataset.path;
            if (cb.checked) state.dupSelected.add(p);
            else state.dupSelected.delete(p);
            render();
        });
    });

    // Junk events
    const rescanJunkBtn = document.getElementById('btn-rescan-junk');
    if (rescanJunkBtn) rescanJunkBtn.addEventListener('click', runJunkScan);

    const retryJunkBtn = document.getElementById('btn-retry-junk');
    if (retryJunkBtn) retryJunkBtn.addEventListener('click', runJunkScan);

    const dismissToast = document.getElementById('btn-dismiss-toast');
    if (dismissToast) {
        dismissToast.addEventListener('click', () => {
            state.junkLastClean = null;
            render();
        });
    }

    const selectSafeBtn = document.getElementById('btn-select-safe');
    if (selectSafeBtn) selectSafeBtn.addEventListener('click', selectSafeJunkOnly);

    const openModalBtn = document.getElementById('btn-open-clean-modal');
    if (openModalBtn) {
        openModalBtn.addEventListener('click', () => {
            state.showCleanConfirm = true;
            render();
        });
    }

    const cancelCleanBtn = document.getElementById('btn-cancel-clean');
    if (cancelCleanBtn) {
        cancelCleanBtn.addEventListener('click', () => {
            state.showCleanConfirm = false;
            render();
        });
    }

    const confirmCleanBtn = document.getElementById('btn-confirm-clean');
    if (confirmCleanBtn) confirmCleanBtn.addEventListener('click', executeJunkClean);

    document.querySelectorAll('[data-toggle-cat]').forEach((hdr) => {
        hdr.addEventListener('click', (e) => {
            if (e.target.closest('.junk-cat-cb')) return;
            const id = hdr.dataset.toggleCat;
            if (state.junkExpanded.has(id)) state.junkExpanded.delete(id);
            else state.junkExpanded.add(id);
            render();
        });
    });

    document.querySelectorAll('.junk-cat-cb').forEach((cb) => {
        cb.addEventListener('change', (e) => {
            e.stopPropagation();
            const catId = cb.dataset.catCb;
            const cat = (state.junkResult?.categories || []).find((c) => c.id === catId);
            if (!cat) return;
            if (cb.checked) cat.items.forEach((it) => state.junkSelected.add(it.id));
            else cat.items.forEach((it) => state.junkSelected.delete(it.id));
            render();
        });
    });

    document.querySelectorAll('.junk-item-cb').forEach((cb) => {
        cb.addEventListener('change', () => {
            const id = cb.dataset.id;
            if (cb.checked) state.junkSelected.add(id);
            else state.junkSelected.delete(id);
            render();
        });
    });

    // Updates (Software & Drivers) events
    const rescanUpdatesBtn = document.getElementById('btn-rescan-updates');
    if (rescanUpdatesBtn) {
        rescanUpdatesBtn.addEventListener('click', () => {
            if (state.updatesSubTab === 'software') runSoftwareCheck();
            else runDriversCheck();
        });
    }

    document.querySelectorAll('[data-subtab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const next = btn.dataset.subtab;
            if (next === state.updatesSubTab) return;
            state.updatesSubTab = next;
            if (next === 'software' && !state.swResult && !state.swScanning) runSoftwareCheck();
            else if (next === 'drivers' && !state.drvResult && !state.drvScanning) runDriversCheck();
            else render();
        });
    });

    const retrySw = document.getElementById('btn-retry-sw');
    if (retrySw) retrySw.addEventListener('click', runSoftwareCheck);

    const dismissSwToast = document.getElementById('btn-dismiss-sw-toast');
    if (dismissSwToast) {
        dismissSwToast.addEventListener('click', () => {
            state.swToast = '';
            render();
        });
    }

    const upgradeAllBtn = document.getElementById('btn-upgrade-all');
    if (upgradeAllBtn) upgradeAllBtn.addEventListener('click', runUpgradeAll);

    document.querySelectorAll('.btn-upgrade-one').forEach((btn) => {
        btn.addEventListener('click', () => runUpgradeOne(btn.dataset.pkgId, btn.dataset.pkgName));
    });

    const retryDrv = document.getElementById('btn-retry-drv');
    if (retryDrv) retryDrv.addEventListener('click', runDriversCheck);

    document.querySelectorAll('[data-drv-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.drvFilter = btn.dataset.drvFilter;
            render();
        });
    });

    document.querySelectorAll('.btn-install-vendor').forEach((btn) => {
        btn.addEventListener('click', () => runInstallVendorTool(btn.dataset.vendorId, btn.dataset.vendorName));
    });

    const installAllDrvBtn = document.getElementById('btn-install-all-drivers');
    if (installAllDrvBtn) {
        installAllDrvBtn.addEventListener('click', () => runInstallSpecificDrivers([], 'todos los drivers pendientes'));
    }

    document.querySelectorAll('.btn-install-driver').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const ids = (btn.dataset.updateIds || '').split(',').filter(Boolean);
            runInstallSpecificDrivers(ids, btn.dataset.driverLabel || 'hardware');
        });
    });

    document.querySelectorAll('[data-toggle-drv-group]').forEach((hdr) => {
        hdr.addEventListener('click', (e) => {
            if (e.target.closest('button')) return;
            const id = hdr.dataset.toggleDrvGroup;
            if (state.drvExpanded.has(id)) state.drvExpanded.delete(id);
            else state.drvExpanded.add(id);
            render();
        });
    });

    const dismissDrvToast = document.getElementById('btn-dismiss-drv-toast');
    if (dismissDrvToast) {
        dismissDrvToast.addEventListener('click', () => {
            state.drvToast = '';
            render();
        });
    }

    // Hardware & Processes events
    const rescanHwBtn = document.getElementById('btn-rescan-hw');
    if (rescanHwBtn) {
        rescanHwBtn.addEventListener('click', () => {
            if (state.hwSubTab === 'processes') runProcessesCheck();
            else runHardwareCheck();
        });
    }

    document.querySelectorAll('[data-hw-subtab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const next = btn.dataset.hwSubtab;
            if (next === state.hwSubTab) return;
            state.hwSubTab = next;
            syncProcTimer();
            if (next === 'processes' && !state.procResult && !state.procLoading) runProcessesCheck();
            else if (next === 'specs' && !state.hwResult && !state.hwLoading) runHardwareCheck();
            else render();
        });
    });

    const procSearch = document.getElementById('proc-search-input');
    if (procSearch) {
        procSearch.addEventListener('input', (e) => {
            state.procQuery = e.target.value;
            render();
        });
    }

    const toggleProcAuto = document.getElementById('btn-toggle-proc-auto');
    if (toggleProcAuto) {
        toggleProcAuto.addEventListener('click', () => {
            state.procAutoRefresh = !state.procAutoRefresh;
            syncProcTimer();
            render();
        });
    }

    const dismissProcToast = document.getElementById('btn-dismiss-proc-toast');
    if (dismissProcToast) {
        dismissProcToast.addEventListener('click', () => {
            state.procToast = '';
            render();
        });
    }

    document.querySelectorAll('.btn-kill-proc').forEach((btn) => {
        btn.addEventListener('click', () => {
            handleKillProcess(Number(btn.dataset.pid), btn.dataset.procName);
        });
    });

    const retryHwBtn = document.getElementById('btn-retry-hw');
    if (retryHwBtn) retryHwBtn.addEventListener('click', runHardwareCheck);

    const exportHwBtn = document.getElementById('btn-export-hw');
    if (exportHwBtn) exportHwBtn.addEventListener('click', exportHardwareTXT);

    const copyHwBtn = document.getElementById('btn-copy-hw');
    if (copyHwBtn) copyHwBtn.addEventListener('click', copyHardwareSummary);

    const exportAppsBtn = document.getElementById('btn-export-apps');
    if (exportAppsBtn) exportAppsBtn.addEventListener('click', exportAppsCSV);

    // Official manufacturer external URL buttons
    document.querySelectorAll('[data-url]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            OpenURL(btn.dataset.url).catch((err) => console.error(err));
        });
    });

    // Uninstaller & Startup (Programas) events
    const rescanAppsBtn = document.getElementById('btn-rescan-apps');
    if (rescanAppsBtn) {
        rescanAppsBtn.addEventListener('click', () => {
            if (state.appsSubTab === 'startup') runStartupCheck();
            else runAppsCheck();
        });
    }

    document.querySelectorAll('[data-apps-subtab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const next = btn.dataset.appsSubtab;
            if (next === state.appsSubTab) return;
            state.appsSubTab = next;
            if (next === 'startup' && !state.startupResult && !state.startupLoading) runStartupCheck();
            else if (next === 'installed' && !state.appsResult && !state.appsLoading) runAppsCheck();
            else render();
        });
    });

    const retryStartupBtn = document.getElementById('btn-retry-startup');
    if (retryStartupBtn) retryStartupBtn.addEventListener('click', runStartupCheck);

    const dismissStartupToast = document.getElementById('btn-dismiss-startup-toast');
    if (dismissStartupToast) {
        dismissStartupToast.addEventListener('click', () => {
            state.startupToast = '';
            render();
        });
    }

    document.querySelectorAll('.startup-toggle-cb').forEach((cb) => {
        cb.addEventListener('change', () => {
            handleToggleStartup(cb.dataset.stName, cb.dataset.stScope, cb.checked);
        });
    });

    const cleanLeftoversBtn = document.getElementById('btn-clean-leftovers');
    if (cleanLeftoversBtn) cleanLeftoversBtn.addEventListener('click', cleanLeftoversNow);

    const dismissLeftoversBtn = document.getElementById('btn-dismiss-leftovers');
    if (dismissLeftoversBtn) {
        dismissLeftoversBtn.addEventListener('click', () => {
            state.leftoversAppName = '';
            state.leftoversItems = [];
            render();
        });
    }

    const retryAppsBtn = document.getElementById('btn-retry-apps');
    if (retryAppsBtn) retryAppsBtn.addEventListener('click', runAppsCheck);

    const dismissAppsToast = document.getElementById('btn-dismiss-apps-toast');
    if (dismissAppsToast) {
        dismissAppsToast.addEventListener('click', () => {
            state.appsToast = '';
            render();
        });
    }

    const appsSearchInput = document.getElementById('apps-search-input');
    if (appsSearchInput) {
        appsSearchInput.addEventListener('input', (e) => {
            state.appsQuery = e.target.value;
            render();
        });
    }

    document.querySelectorAll('[data-apps-sort]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.appsSort = btn.dataset.appsSort;
            render();
        });
    });

    document.querySelectorAll('.btn-uninstall-app').forEach((btn) => {
        btn.addEventListener('click', () => {
            const appObj = (state.appsResult?.items || []).find((x) => x.id === btn.dataset.appId);
            if (!appObj) return;
            state.appConfirmTarget = appObj;
            render();
        });
    });

    const cancelUninstall = document.getElementById('btn-cancel-uninstall');
    if (cancelUninstall) {
        cancelUninstall.addEventListener('click', () => {
            state.appConfirmTarget = null;
            render();
        });
    }

    const confirmUninstall = document.getElementById('btn-confirm-uninstall');
    if (confirmUninstall) confirmUninstall.addEventListener('click', executeUninstallApp);
}

// Close context menu when clicking outside
window.addEventListener('click', (e) => {
    if (state.contextMenu && !e.target.closest('#disk-context-menu')) {
        state.contextMenu = null;
        render();
    }
});

window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.contextMenu) {
        state.contextMenu = null;
        render();
        return;
    }
    if (state.activeTab !== 'disks') return;
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if ((e.key === 'Backspace' || (e.altKey && e.key === 'ArrowUp')) && state.view && state.view.parentPath && !state.scanning) {
        e.preventDefault();
        navigateToFolder(state.view.parentPath);
    }
});

EventsOn('scan:progress', (progress) => {
    if (!state.scanning) return;
    state.progress = progress;
    if (state.activeTab === 'junk') return;
    const banner = document.querySelector('.scan-banner');
    if (banner) {
        banner.outerHTML = renderScanBanner();
        const cancelBtn = document.getElementById('btn-cancel-scan');
        if (cancelBtn) cancelBtn.addEventListener('click', () => CancelScan());
    } else {
        render();
    }
});

EventsOn('scan:complete', (view) => {
    state.scanning = false;
    state.progress = null;
    state.view = view;
    state.visibleLimit = PAGE_SIZE;
    if (state.activeTab === 'duplicates') {
        runDuplicatesScan();
    } else {
        render();
    }
});

EventsOn('scan:error', (errMsg) => {
    state.scanning = false;
    state.progress = null;
    state.error = errMsg;
    render();
});

render();
loadDrives();

// Quietly pre-warm fast tabs in the background so switching tabs feels instantaneous
setTimeout(() => {
    if (!state.appsResult) runAppsCheck(true);
    if (!state.startupResult) runStartupCheck(true);
    if (!state.hwResult) {
        GetHardware()
            .then((res) => {
                if (res && !state.hwResult) {
                    state.hwResult = res;
                    if (state.activeTab === 'hardware') render();
                }
            })
            .catch(() => {});
    }
}, 400);
