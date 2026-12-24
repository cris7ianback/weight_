import {
    CheckSoftware,
    UpgradeSoftware,
    UpgradeSoftwareQueue,
    CancelSoftwareUpgrade,
    CheckDrivers,
    CheckWindowsDriverUpdates,
    SearchCatalogDrivers,
    UpdateSingleDeviceInApp,
    InstallDriversAdvanced,
    InstallManufacturerUpdater,
    LaunchLocalTool,
    GetHardware,
    InstallDependency,
    CreateDriverRestorePoint,
    BackupDrivers,
    InstallDriverInfFolder,
    RescanHardware,
    OpenDeviceManager,
    OpenWindowsDriverSettings,
    AnalyzeDriverStore,
    CleanDriverStorePackages,
} from '../../wailsjs/go/main/App';
import { state, triggerRender } from '../state';
import { formatBytes, formatDuration, escapeHtml, icons } from '../utils';
import { runSystemDiagnostics } from './home';

// ---------------- Software (winget silent in-app updater) ----------------

export async function runSoftwareCheck() {
    state.swScanning = true;
    state.swError = '';
    state.swActiveProgress = null;
    triggerRender();
    try {
        const res = await CheckSoftware();
        state.swResult = res;
        state.swItemStatus = {};
        state.swSelected = new Set((res?.items || []).map((it) => it.id));
        if (res && res.error) state.swError = res.error;
    } catch (err) {
        state.swError = String(err);
    } finally {
        state.swScanning = false;
        triggerRender();
    }
}

export async function runUpgradeOne(id, name) {
    if (!id || state.swUpgradingId || state.swBatchRunning) return;
    state.swUpgradingId = id;
    state.swToast = '';
    state.swActiveProgress = {
        id,
        name,
        phase: 'preparing',
        percent: 6,
        message: 'Preparando actualización silenciosa dentro de Weight...',
        queueIndex: 1,
        queueTotal: 1,
        done: false,
    };
    state.swItemStatus[id] = state.swActiveProgress;
    triggerRender();

    try {
        const res = await UpgradeSoftware(id, name);
        if (res.success) {
            state.swSelected.delete(id);
            state.swItemStatus[id] = {
                id,
                name,
                phase: 'done',
                percent: 100,
                message: 'Actualizado correctamente dentro de Weight.',
                done: true,
                success: true,
            };
        } else {
            state.swItemStatus[id] = {
                id,
                name,
                phase: 'error',
                percent: 100,
                message: res.message,
                done: true,
                success: false,
            };
        }
    } catch (err) {
        state.swToast = `Error actualizando ${name}: ${err}`;
    } finally {
        state.swUpgradingId = '';
        state.swActiveProgress = null;
        triggerRender();
    }
}

export async function runUpgradeSelectedQueue() {
    if (state.swUpgradingId || state.swBatchRunning) return;
    const items = state.swResult?.items || [];
    const targets = items
        .filter((it) => state.swSelected.has(it.id) && !(state.swItemStatus[it.id]?.done && state.swItemStatus[it.id]?.success))
        .map((it) => ({ id: it.id, name: it.name }));

    if (targets.length === 0) return;

    state.swBatchRunning = true;
    state.swUpgradingId = '__queue__';
    state.swToast = '';
    targets.forEach((t, idx) => {
        state.swItemStatus[t.id] = {
            id: t.id,
            name: t.name,
            phase: idx === 0 ? 'preparing' : 'queued',
            percent: idx === 0 ? 5 : 0,
            message: idx === 0 ? 'Iniciando actualización silenciosa...' : 'En cola...',
            queueIndex: idx + 1,
            queueTotal: targets.length,
            done: false,
        };
    });
    triggerRender();

    try {
        const res = await UpgradeSoftwareQueue(targets);
        state.swToast = res.message;
    } catch (err) {
        state.swToast = `Error en la cola de actualización: ${err}`;
    } finally {
        state.swBatchRunning = false;
        state.swUpgradingId = '';
        state.swActiveProgress = null;
        triggerRender();
    }
}

async function installWingetFromUpdatesTab() {
    if (state.sysInstallingId) return;
    state.sysInstallingId = 'winget';
    state.swToast = '';
    triggerRender();
    try {
        const res = await InstallDependency('winget');
        state.swToast = res.message;
        await runSystemDiagnostics(true);
        if (res.success) {
            await runSoftwareCheck();
        }
    } catch (err) {
        state.swToast = `Error instalando winget: ${err}`;
    } finally {
        state.sysInstallingId = '';
        triggerRender();
    }
}

// ---------------- Drivers Center ----------------

export async function runDriversCheck() {
    state.drvScanning = true;
    state.drvError = '';
    triggerRender();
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
        triggerRender();

        hydrateOnlineDriverUpdates();
    } catch (err) {
        state.drvError = String(err);
        state.drvScanning = false;
        triggerRender();
    }
}

function doesDriverMatchUpdate(device, u) {
    const devShort = (device.shortHardwareId || '').toUpperCase();
    const updShort = (u.shortHardwareId || '').toUpperCase();
    if (devShort && updShort && devShort === updShort) {
        return true;
    }

    const devFull = (device.hardwareId || '').toUpperCase();
    const updFull = (u.driverHardwareId || '').toUpperCase();
    if (devFull && updFull && (devFull.includes(updFull) || updFull.includes(devFull))) {
        return true;
    }

    const dName = (device.deviceName || device.name || '').toLowerCase();
    const uModel = (u.driverModel || '').trim().toLowerCase();
    if (uModel && dName && (dName.includes(uModel) || uModel.includes(dName))) {
        return true;
    }

    const dClass = (device.deviceClass || '').toLowerCase();
    const uClass = (u.driverClass || '').toLowerCase();
    const dManufFirst = ((device.manufacturer || device.detectedVendor || '').toLowerCase().split(/\s+/)[0]) || '';
    const uTitle = (u.title || '').toLowerCase();
    if (uClass && dClass && uClass.includes(dClass) && dManufFirst && dManufFirst.length >= 3 && uTitle.includes(dManufFirst)) {
        return true;
    }

    return false;
}

async function hydrateOnlineDriverUpdates() {
    if (!state.drvResult || state.drvCheckingOnline) return;
    state.drvCheckingOnline = true;
    triggerRender();
    try {
        const problems = state.drvResult.problemDevices || [];
        const items = state.drvResult.items || [];

        const [wuRes, catMap] = await Promise.all([
            CheckWindowsDriverUpdates().catch(() => ({ updates: [] })),
            SearchCatalogDrivers(problems, items).catch(() => ({})),
        ]);

        const updates = wuRes?.updates || [];
        const matchedWU = new Set();
        let totalFound = 0;

        // 1. Match Problem / Missing-Driver Devices (WU first, then Microsoft Update Catalog .cab)
        for (const p of state.drvResult.problemDevices || []) {
            for (let i = 0; i < updates.length; i++) {
                if (matchedWU.has(i)) continue;
                const u = updates[i];
                if (doesDriverMatchUpdate(p, u)) {
                    p.updateAvailable = true;
                    p.updateId = 'wu:' + u.updateId;
                    p.updateSource = 'wu';
                    p.updateTitle = u.title;
                    p.updateSize = u.sizeBytes || 0;
                    matchedWU.add(i);
                    totalFound++;
                    break;
                }
            }
            if (!p.updateAvailable && catMap) {
                const k = (p.shortHardwareId || p.hardwareId || '').toUpperCase();
                const cm = catMap[k];
                if (cm && cm.catalogId) {
                    p.updateAvailable = true;
                    p.updateId = 'cat:' + cm.catalogId;
                    p.updateSource = 'catalog';
                    p.updateTitle = cm.title;
                    p.updateVersion = cm.version || '';
                    p.updateSize = cm.sizeBytes || 0;
                    totalFound++;
                }
            }
        }

        // 2. Match Installed Hardware Groups (WU + Microsoft Update Catalog .cab)
        for (const g of state.drvResult.groups || []) {
            g.updatesCount = 0;
            for (const d of g.drivers || []) {
                for (let i = 0; i < updates.length; i++) {
                    if (matchedWU.has(i)) continue;
                    const u = updates[i];
                    if (doesDriverMatchUpdate(d, u)) {
                        d.updateAvailable = true;
                        d.updateId = 'wu:' + u.updateId;
                        d.updateSource = 'wu';
                        d.updateTitle = u.title;
                        d.updateVersionDate = u.driverVerDate || '';
                        d.updateSize = u.sizeBytes || 0;
                        d.rebootRequired = Boolean(u.rebootRequired);
                        g.updatesCount++;
                        matchedWU.add(i);
                        totalFound++;
                        state.drvExpanded.add(g.classId);
                        break;
                    }
                }
                if (!d.updateAvailable && catMap) {
                    const k = (d.shortHardwareId || '').toUpperCase();
                    const cm = catMap[k];
                    if (cm && cm.catalogId) {
                        d.updateAvailable = true;
                        d.updateId = 'cat:' + cm.catalogId;
                        d.updateSource = 'catalog';
                        d.updateTitle = cm.title;
                        d.updateVersion = cm.version || '';
                        d.updateVersionDate = cm.lastUpdated || '';
                        d.updateSize = cm.sizeBytes || 0;
                        g.updatesCount++;
                        totalFound++;
                        state.drvExpanded.add(g.classId);
                    }
                }
            }
            if (g.drivers) {
                g.drivers.sort((a, b) => Number(Boolean(b.updateAvailable)) - Number(Boolean(a.updateAvailable)));
            }
        }

        const unmatched = updates
            .filter((_, i) => !matchedWU.has(i))
            .map((u) => ({ ...u, updateId: 'wu:' + u.updateId }));
        totalFound += unmatched.length;

        state.drvResult.pendingUpdates = totalFound;
        state.drvResult.unmatchedUpdates = unmatched;
        if (state.drvResult.groups) {
            state.drvResult.groups.sort((a, b) => (b.updatesCount > 0) - (a.updatesCount > 0));
        }
    } catch (err) {
        console.error('Error buscando actualizaciones online:', err);
    } finally {
        state.drvCheckingOnline = false;
        triggerRender();
    }
}

async function runInstallDriversLive(updateIds, label) {
    if (state.drvInstallProgress && !state.drvInstallProgress.done) return;
    state.drvToast = '';
    const singleKey = updateIds && updateIds.length === 1 ? updateIds[0] : '';
    const initProg = {
        targetId: singleKey,
        phase: 'starting',
        percent: 5,
        currentTitle: label || 'Controladores seleccionados',
        message: 'Iniciando descarga e instalación directa en Weight...',
        done: false,
        success: false,
    };
    state.drvInstallProgress = initProg;
    if (singleKey) state.drvRowStatus[singleKey] = initProg;
    triggerRender();

    try {
        const res = await InstallDriversAdvanced({
            updateIds: updateIds || [],
            label: label || 'controladores',
            createRestorePoint: Boolean(state.drvCreateRestorePoint),
        });
        const finalProg = {
            targetId: singleKey,
            phase: res.success ? 'done' : 'error',
            percent: 100,
            message: res.message,
            done: true,
            success: res.success,
        };
        if (!state.drvInstallProgress || !state.drvInstallProgress.done) {
            state.drvInstallProgress = finalProg;
        }
        if (singleKey) state.drvRowStatus[singleKey] = finalProg;
        if (res.success && (!singleKey || updateIds.length > 1)) {
            await runDriversCheck();
        }
    } catch (err) {
        const errProg = {
            targetId: singleKey,
            phase: 'error',
            percent: 100,
            message: `Error instalando driver: ${err}`,
            done: true,
            success: false,
        };
        state.drvInstallProgress = errProg;
        if (singleKey) state.drvRowStatus[singleKey] = errProg;
    }
    triggerRender();
}

async function runSingleDeviceDirectCheckAndInstall(req) {
    if (state.drvInstallProgress && !state.drvInstallProgress.done) return;
    const key = req.shortHardwareId || req.hardwareId;
    if (!key) return;
    state.drvToast = '';
    const initProg = {
        targetId: key,
        phase: 'searching',
        percent: 6,
        currentTitle: req.deviceName,
        message: 'Consultando último paquete WHQL firmado...',
        done: false,
        success: false,
    };
    state.drvInstallProgress = initProg;
    state.drvRowStatus[key] = initProg;
    triggerRender();

    try {
        const res = await UpdateSingleDeviceInApp({
            hardwareId: req.hardwareId || '',
            shortHardwareId: req.shortHardwareId || '',
            deviceName: req.deviceName || 'Dispositivo',
            currentVersion: req.currentVersion || '',
            currentDate: req.currentDate || '',
            forceReinstall: Boolean(req.forceReinstall),
            createRestorePoint: Boolean(state.drvCreateRestorePoint),
        });
        const finalProg = state.drvRowStatus[key] || {
            targetId: key,
            phase: res.success ? 'done' : 'error',
            percent: 100,
            message: res.message,
            done: true,
            success: res.success,
        };
        finalProg.done = true;
        finalProg.success = res.success;
        if (res.message) finalProg.message = res.message;
        state.drvRowStatus[key] = finalProg;
        state.drvInstallProgress = finalProg;
    } catch (err) {
        const errProg = {
            targetId: key,
            phase: 'error',
            percent: 100,
            message: `Error: ${err}`,
            done: true,
            success: false,
        };
        state.drvRowStatus[key] = errProg;
        state.drvInstallProgress = errProg;
    }
    triggerRender();
}

async function runDriverUtilityAction(kind) {
    if (state.drvToolBusy) return;
    state.drvToolBusy = kind;
    state.drvToast = '';
    triggerRender();
    try {
        let res = null;
        if (kind === 'restore_point') {
            res = await CreateDriverRestorePoint();
        } else if (kind === 'backup') {
            res = await BackupDrivers();
        } else if (kind === 'inf') {
            res = await InstallDriverInfFolder();
            if (res?.success) await runDriversCheck();
        } else if (kind === 'rescan') {
            res = await RescanHardware();
            if (res?.success) await runDriversCheck();
        }
        if (res && res.message) {
            state.drvToast = res.message;
        }
    } catch (err) {
        state.drvToast = `Error ejecutando acción: ${err}`;
    } finally {
        state.drvToolBusy = '';
        triggerRender();
    }
}

async function runInstallVendorTool(wingetId, toolName) {
    if (!wingetId || state.installingVendorId) return;
    state.installingVendorId = wingetId;
    state.drvToast = '';
    triggerRender();
    try {
        const res = await InstallManufacturerUpdater(wingetId);
        state.drvToast = `${toolName}: ${res.message}`;
        if (res.success) {
            const hwRes = await GetHardware().catch(() => null);
            if (hwRes) state.hwResult = hwRes;
        }
    } catch (err) {
        state.drvToast = `Error instalando ${toolName}: ${err}`;
    } finally {
        state.installingVendorId = '';
        triggerRender();
    }
}

// ---------------- DriverStore Unused Packages ----------------

export async function runDriverStoreScan() {
    state.drvStoreLoading = true;
    triggerRender();
    try {
        const res = await AnalyzeDriverStore();
        state.drvStoreResult = res;
        state.drvStoreSelected = new Set();
    } catch (err) {
        state.drvToast = `Error analizando DriverStore: ${err}`;
    } finally {
        state.drvStoreLoading = false;
        triggerRender();
    }
}

function getSelectedDriverStoreStats() {
    const items = state.drvStoreResult?.items || [];
    let count = 0;
    let bytes = 0;
    const names = [];
    for (const it of items) {
        if (!it.inUse && state.drvStoreSelected.has(it.publishedName)) {
            count++;
            bytes += it.sizeBytes || 0;
            names.push(it.publishedName);
        }
    }
    return { count, bytes, names };
}

async function executeDriverStoreClean() {
    const sel = getSelectedDriverStoreStats();
    if (sel.count === 0 || state.drvStoreCleaning) return;
    state.drvStoreCleaning = true;
    state.drvToast = '';
    triggerRender();
    try {
        const res = await CleanDriverStorePackages(sel.names);
        state.drvToast = res.message;
        if (res.success) {
            await runDriverStoreScan();
        }
    } catch (err) {
        state.drvToast = `Error limpiando DriverStore: ${err}`;
    } finally {
        state.drvStoreCleaning = false;
        triggerRender();
    }
}

// ---------------- Renderers ----------------

function renderDriverInstallProgressCard() {
    const p = state.drvInstallProgress;
    if (!p) return '';
    const isErr = p.phase === 'error' || (p.done && !p.success);
    const isDoneOk = p.done && p.success;
    const borderCls = isErr ? 'err' : isDoneOk ? 'ok' : 'active';

    return `
        <div class="drv-progress-card ${borderCls}">
            <div class="drv-progress-top">
                <div style="display:flex; align-items:center; gap:10px; min-width:0;">
                    ${!p.done ? '<div class="spinner"></div>' : ''}
                    <div style="min-width:0;">
                        <div class="junk-cat-title">
                            ${
                                isErr
                                    ? 'No se pudo completar la instalación'
                                    : isDoneOk
                                      ? 'Actualización de drivers completada'
                                      : 'Instalando controladores firmados (WHQL)...'
                            }
                        </div>
                        <div class="junk-cat-desc" style="white-space:normal;">${escapeHtml(p.message)}</div>
                    </div>
                </div>
                <div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
                    ${p.rebootRequired ? '<span class="safety-tag review">Reinicio recomendado</span>' : ''}
                    <span class="drv-pct-text">${p.percent || 0}%</span>
                    ${p.done ? '<button id="btn-dismiss-drv-prog" class="btn btn-ghost">✕</button>' : ''}
                </div>
            </div>
            <div class="drv-progress-track">
                <div class="drv-progress-fill ${borderCls}" style="width:${Math.min(100, Math.max(4, p.percent || 0))}%"></div>
            </div>
        </div>
    `;
}

function renderDriversSubView(subTabsHtml) {
    if (state.drvScanning) {
        return `
            <main class="main-content">
                <div class="junk-container">
                    ${subTabsHtml}
                    <div class="empty-state" style="height: 55vh;">
                        <div class="spinner" style="width: 22px; height: 22px;"></div>
                        <h2>Auditando dispositivos Plug & Play y drivers firmados...</h2>
                        <p>Detectando errores de dispositivo, Hardware IDs, firmas digitales WHQL y antigüedad real.</p>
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
    const pendingTotal = res?.pendingUpdates || 0;
    const probCount = res?.problemCount || 0;

    const drvToastHtml = state.drvToast
        ? `
            <div class="junk-toast">
                <span>${escapeHtml(state.drvToast)}</span>
                <button id="btn-dismiss-drv-toast" class="btn btn-ghost">✕</button>
            </div>
        `
        : '';

    // Safety & Technician Toolbar
    const toolsBarHtml = `
        <div class="drv-tools-strip">
            <div class="drv-mode-pills">
                <button class="filter-pill ${state.drvViewMode === 'audit' ? 'active' : ''}" data-drv-view="audit">
                    Dispositivos (${res?.totalDrivers || 0})
                </button>
                <button class="filter-pill ${state.drvViewMode === 'vendors' ? 'active' : ''}" data-drv-view="vendors">
                    Asistentes Oficiales (${(state.hwResult?.updaters || []).length})
                </button>
                <button class="filter-pill ${state.drvViewMode === 'store' ? 'active' : ''}" data-drv-view="store">
                    Limpiar DriverStore antiguo
                </button>
            </div>
            <div class="drv-quick-tools">
                <button class="btn btn-ghost" data-drv-tool="backup" ${state.drvToolBusy ? 'disabled' : ''} title="Exportar copia de seguridad de todos tus drivers instalados a una carpeta">
                    ${state.drvToolBusy === 'backup' ? 'Exportando...' : 'Respaldar drivers'}
                </button>
                <button class="btn btn-ghost" data-drv-tool="restore_point" ${state.drvToolBusy ? 'disabled' : ''} title="Crear un Punto de restauración oficial de Windows">
                    ${state.drvToolBusy === 'restore_point' ? 'Creando...' : 'Punto restauración'}
                </button>
                <button class="btn btn-ghost" data-drv-tool="inf" ${state.drvToolBusy ? 'disabled' : ''} title="Instalar un paquete de driver descargado (.inf) desde una carpeta">
                    ${state.drvToolBusy === 'inf' ? 'Instalando...' : 'Instalar .INF'}
                </button>
                <button class="btn btn-ghost" data-drv-tool="rescan" ${state.drvToolBusy ? 'disabled' : ''} title="Re-escanear cambios Plug & Play de hardware">
                    Re-detectar PnP
                </button>
                <button class="btn btn-ghost" id="btn-open-devmgmt" title="Abrir el Administrador de dispositivos de Windows">
                    Admin. dispositivos
                </button>
            </div>
        </div>
    `;

    // ---- VIEW MODE: OFFICIAL VENDOR ASSISTANTS ----
    if (state.drvViewMode === 'vendors') {
        const updaters = state.hwResult?.updaters || [];
        const cardsHtml =
            updaters.length === 0
                ? `<div class="empty-state" style="height:35vh;"><h2>Sin asistentes específicos</h2><p>Usa la vista Dispositivos para actualizar mediante paquetes WHQL oficiales.</p></div>`
                : updaters
                      .map((u) => {
                          const isInst = state.installingVendorId === u.wingetId;
                          let primaryBtn = '';
                          if (u.isInstalled && u.launchCmd) {
                              primaryBtn = `<button class="btn btn-primary btn-launch-vendor" data-launch="${escapeHtml(u.launchCmd)}">Abrir ${escapeHtml(u.vendor)}</button>`;
                          } else if (u.wingetId) {
                              primaryBtn = `
                                <button class="btn ${u.isInstalled ? '' : 'btn-primary'} btn-install-vendor" data-vendor-id="${escapeHtml(u.wingetId)}" data-vendor-name="${escapeHtml(u.toolName)}" ${state.installingVendorId ? 'disabled' : ''}>
                                    ${isInst ? 'Instalando...' : u.isInstalled ? 'Reinstalar / Actualizar' : 'Instalar automáticamente'}
                                </button>
                              `;
                          }

                          return `
                            <div class="hw-card full">
                                <div class="hw-card-top">
                                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                                        <span class="junk-cat-title" style="font-size:14px;">${escapeHtml(u.toolName)}</span>
                                        ${u.matchedFor ? `<span class="safety-tag">${escapeHtml(u.matchedFor)}</span>` : ''}
                                        ${u.isInstalled ? '<span class="safety-tag ok">Instalado en tu PC ✓</span>' : ''}
                                    </div>
                                    <div style="display:flex; gap:8px; align-items:center;">
                                        ${primaryBtn}
                                        <button class="btn btn-ghost" data-url="${escapeHtml(u.officialUrl)}">
                                            Web oficial ${icons.external}
                                        </button>
                                    </div>
                                </div>
                                <div class="hw-card-meta">${escapeHtml(u.description)}</div>
                            </div>
                        `;
                      })
                      .join('');

        return `
            <main class="main-content">
                <div class="junk-container">
                    ${subTabsHtml}
                    ${drvToastHtml}
                    ${toolsBarHtml}
                    <div class="junk-header">
                        <div>
                            <div class="junk-total-label">Herramientas directas para tu hardware detectado</div>
                            <div class="junk-total-value">Asistentes Oficiales OEM / GPU</div>
                            <div class="junk-total-sub">Para tarjetas gráficas dedicadas (NVIDIA GeForce / AMD Radeon) y BIOS de placa madre, las herramientas oficiales ofrecen versiones día-cero más recientes que Windows Update.</div>
                        </div>
                    </div>
                    <div class="hw-grid">${cardsHtml}</div>
                </div>
            </main>
        `;
    }

    // ---- VIEW MODE: DRIVERSTORE CLEANER ----
    if (state.drvViewMode === 'store') {
        if (state.drvStoreLoading || state.drvStoreCleaning) {
            return `
                <main class="main-content">
                    <div class="junk-container">
                        ${subTabsHtml}
                        ${toolsBarHtml}
                        <div class="empty-state" style="height:45vh;">
                            <div class="spinner" style="width:22px; height:22px;"></div>
                            <h2>${state.drvStoreCleaning ? 'Eliminando paquetes de drivers antiguos...' : 'Analizando DriverStore de Windows...'}</h2>
                            <p>Comparando paquetes oem.inf almacenados en System32\\DriverStore contra los dispositivos activos.</p>
                        </div>
                    </div>
                </main>
            `;
        }

        const stRes = state.drvStoreResult;
        const stItems = stRes?.items || [];
        const sel = getSelectedDriverStoreStats();

        const storeRowsHtml =
            stItems.length === 0
                ? `<div class="empty-state" style="height:35vh;"><h2>Sin paquetes de terceros en DriverStore</h2></div>`
                : stItems
                      .map((it) => {
                          const checked = state.drvStoreSelected.has(it.publishedName);
                          return `
                            <div class="update-row">
                                <label class="junk-item-left" style="cursor:${it.inUse ? 'default' : 'pointer'};">
                                    ${
                                        it.inUse
                                            ? '<span class="safety-tag ok">Activo</span>'
                                            : `<input type="checkbox" class="junk-checkbox drv-store-cb" data-inf="${escapeHtml(it.publishedName)}" ${checked ? 'checked' : ''} />`
                                    }
                                    <div class="junk-item-meta">
                                        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                                            <span class="junk-cat-title">${escapeHtml(it.provider || 'Proveedor')} — ${escapeHtml(it.originalName || it.publishedName)}</span>
                                            <span class="safety-tag">${escapeHtml(it.publishedName)}</span>
                                            ${it.className ? `<span class="safety-tag">${escapeHtml(it.className)}</span>` : ''}
                                            ${!it.inUse ? '<span class="safety-tag review">Sin uso (versión antigua)</span>' : ''}
                                        </div>
                                        <span class="junk-item-sub">Versión ${escapeHtml(it.version || '—')}${it.date ? ` · Fecha ${escapeHtml(it.date)}` : ''}</span>
                                    </div>
                                </label>
                                <div class="junk-item-right">
                                    <span class="junk-item-size">${it.sizeBytes > 0 ? formatBytes(it.sizeBytes) : '—'}</span>
                                </div>
                            </div>
                        `;
                      })
                      .join('');

        return `
            <main class="main-content">
                <div class="junk-container">
                    ${subTabsHtml}
                    ${drvToastHtml}
                    ${toolsBarHtml}
                    <div class="junk-header">
                        <div>
                            <div class="junk-total-label">Almacén de Controladores (DriverStore\\FileRepository)</div>
                            <div class="junk-total-value">${formatBytes(stRes?.reclaimableBytes || 0)} en paquetes sin uso</div>
                            <div class="junk-total-sub">${stRes?.unusedPackages || 0} paquetes antiguos sin usar de ${stRes?.totalPackages || 0} totales · Los drivers activos están bloqueados para tu seguridad.</div>
                        </div>
                        <div class="junk-actions">
                            <button id="btn-rescan-drvstore" class="btn btn-ghost">Re-analizar</button>
                            <button id="btn-clean-drvstore" class="btn btn-danger" ${sel.count === 0 ? 'disabled' : ''}>
                                Eliminar antiguos (${sel.count} · ${formatBytes(sel.bytes)})
                            </button>
                        </div>
                    </div>
                    <div class="junk-list">${storeRowsHtml}</div>
                </div>
            </main>
        `;
    }

    // ---- VIEW MODE: MAIN AUDIT, PROBLEM DEVICES & WHQL UPDATES ----

    // Summary KPI Cards
    const kpiCardsHtml = `
        <div class="drv-kpi-grid">
            <div class="drv-kpi-card ${pendingTotal > 0 ? 'highlight' : ''}">
                <span class="drv-kpi-label">Actualizaciones WHQL</span>
                <span class="drv-kpi-val">${state.drvCheckingOnline ? 'Buscando...' : pendingTotal}</span>
                <span class="drv-kpi-sub">${state.drvCheckingOnline ? 'Consultando Windows Update' : pendingTotal > 0 ? 'Listas para instalar' : 'Ninguna pendiente'}</span>
            </div>
            <div class="drv-kpi-card ${probCount > 0 ? 'danger' : ''}">
                <span class="drv-kpi-label">Errores / Sin driver</span>
                <span class="drv-kpi-val">${probCount}</span>
                <span class="drv-kpi-sub">${probCount > 0 ? 'Requieren atención' : 'Todo el hardware operativo ✓'}</span>
            </div>
            <div class="drv-kpi-card">
                <span class="drv-kpi-label">Drivers auditados</span>
                <span class="drv-kpi-val">${res?.totalDrivers || 0}</span>
                <span class="drv-kpi-sub">${(res?.unsignedCount || 0) === 0 ? '100% firmados digitalmente ✓' : `${res.unsignedCount} sin firma WHQL`}</span>
            </div>
            <div class="drv-kpi-card">
                <span class="drv-kpi-label">Drivers +3 años</span>
                <span class="drv-kpi-val">${res?.veryObsoleteCount || 0}</span>
                <span class="drv-kpi-sub">Excluye drivers base de Windows</span>
            </div>
        </div>
    `;

    const installBusy = Boolean(state.drvInstallProgress && !state.drvInstallProgress.done);

    // Collect every discovered updateId across problemDevices, groups, and unmatchedUpdates for 1-click "Actualizar todos"
    const allDiscoveredUpdateIds = [];
    for (const p of res?.problemDevices || []) {
        if (p.updateAvailable && p.updateId) allDiscoveredUpdateIds.push(p.updateId);
    }
    for (const g of res?.groups || []) {
        for (const d of g.drivers || []) {
            if (d.updateAvailable && d.updateId) allDiscoveredUpdateIds.push(d.updateId);
        }
    }
    for (const u of res?.unmatchedUpdates || []) {
        if (u.updateId) allDiscoveredUpdateIds.push(u.updateId);
    }

    // Problem / Missing-Driver Devices Box (Code 28, Code 43, Code 10, etc.)
    const problems = res?.problemDevices || [];
    const problemsBoxHtml =
        problems.length > 0
            ? `
                <div class="wu-box drv-problem-box">
                    <div class="wu-box-title" style="color: var(--danger); display:flex; align-items:center; gap:6px;">
                        ${icons.alert} Dispositivos con error o sin controlador instalado (${problems.length})
                    </div>
                    ${problems
                        .map((p) => {
                            const rowKey = p.updateId || p.shortHardwareId || p.hardwareId || '';
                            const rowSt = rowKey ? state.drvRowStatus[rowKey] : null;
                            const isDoneOk = Boolean(rowSt?.done && rowSt?.success);

                            const primaryBtn = isDoneOk
                                ? `<span class="safety-tag ok" style="padding: 2px 10px;">Instalado ✓</span>`
                                : p.updateAvailable && p.updateId
                                  ? `<button class="btn btn-primary btn-install-driver" data-update-ids="${escapeHtml(p.updateId)}" data-driver-label="${escapeHtml(p.name)}" ${installBusy ? 'disabled' : ''}>Actualizar aquí${p.updateSize > 0 ? ` (${formatBytes(p.updateSize)})` : ''}</button>`
                                  : p.shortHardwareId || p.hardwareId
                                    ? `<button class="btn btn-primary btn-direct-check-drv"
                                            data-hwid="${escapeHtml(p.hardwareId || '')}"
                                            data-shorthw="${escapeHtml(p.shortHardwareId || '')}"
                                            data-dname="${escapeHtml(p.name)}"
                                            data-dver=""
                                            data-ddate=""
                                            data-force="1"
                                            ${installBusy ? 'disabled' : ''}>
                                            Buscar e instalar aquí
                                       </button>`
                                    : '';

                            return `
                                <div class="hw-subitem" style="align-items:flex-start; flex-direction:column; gap:8px;">
                                    <div style="display:flex; width:100%; align-items:flex-start; justify-content:space-between; gap:12px; flex-wrap:wrap;">
                                        <div style="min-width:0; flex:1;">
                                            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                                                <span class="junk-cat-title">${escapeHtml(p.name)}</span>
                                                <span class="safety-tag obsolete">${escapeHtml(p.errorTitle)}</span>
                                                ${p.detectedVendor ? `<span class="safety-tag">Chip: ${escapeHtml(p.detectedVendor)}</span>` : ''}
                                            </div>
                                            <div class="junk-cat-desc" style="white-space:normal; margin-top:2px;">${escapeHtml(p.errorSolution)}</div>
                                            ${
                                                p.shortHardwareId
                                                    ? `<button class="hwid-pill" data-copy-hwid="${escapeHtml(p.hardwareId || p.shortHardwareId)}" title="Clic para copiar Hardware ID completo">${escapeHtml(p.shortHardwareId)}</button>`
                                                    : ''
                                            }
                                        </div>
                                        <div style="display:flex; gap:6px; flex-wrap:wrap; flex-shrink:0;">
                                            ${primaryBtn}
                                        </div>
                                    </div>
                                    ${
                                        rowSt && !rowSt.done
                                            ? `
                                            <div style="width:100%;">
                                                <div class="sw-inline-prog-meta"><span>${escapeHtml(rowSt.message)}</span><span>${rowSt.percent || 0}%</span></div>
                                                <div class="drv-progress-track"><div class="drv-progress-fill" style="width:${Math.max(5, rowSt.percent || 0)}%"></div></div>
                                            </div>
                                            `
                                            : ''
                                    }
                                </div>
                            `;
                        })
                        .join('')}
                </div>
            `
            : '';

    // Unmatched Windows Update Drivers Box
    const unmatched = res?.unmatchedUpdates || [];
    const unmatchedBoxHtml =
        unmatched.length > 0
            ? `
                <div class="wu-box">
                    <div class="wu-box-title">Actualizaciones opcionales de hardware/firmware en Windows Update (${unmatched.length})</div>
                    ${unmatched
                        .map(
                            (u) => `
                            <div class="hw-subitem">
                                <div style="min-width:0;">
                                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                                        <span class="junk-cat-title">${escapeHtml(u.title)}</span>
                                        ${u.driverVerDate ? `<span class="safety-tag">Fecha ${escapeHtml(u.driverVerDate)}</span>` : ''}
                                        ${u.rebootRequired ? `<span class="safety-tag review">Requiere reinicio</span>` : ''}
                                    </div>
                                    <div class="junk-cat-desc">
                                        ${escapeHtml(u.driverClass || 'Hardware')}${u.shortHardwareId ? ` · ${escapeHtml(u.shortHardwareId)}` : ''}${u.sizeBytes > 0 ? ` · ${formatBytes(u.sizeBytes)}` : ''}
                                    </div>
                                </div>
                                <button class="btn btn-primary btn-install-driver" data-update-ids="${escapeHtml(u.updateId)}" data-driver-label="${escapeHtml(u.title)}">
                                    Instalar
                                </button>
                            </div>
                        `
                        )
                        .join('')}
                </div>
            `
            : '';

    // Filter + Search Bar for Installed Hardware Drivers
    const q = state.drvQuery.trim().toLowerCase();
    const filterBarHtml = `
        <div class="drv-filter-bar">
            <div class="subtabs" style="flex-wrap:wrap;">
                <button class="filter-pill ${state.drvFilter === 'key' ? 'active' : ''}" data-drv-filter="key">Hardware principal</button>
                <button class="filter-pill ${state.drvFilter === 'updates' ? 'active' : ''}" data-drv-filter="updates">Con actualización (${pendingTotal})</button>
                <button class="filter-pill ${state.drvFilter === 'obsolete' ? 'active' : ''}" data-drv-filter="obsolete">Antiguos (+3 años)</button>
                <button class="filter-pill ${state.drvFilter === 'all' ? 'active' : ''}" data-drv-filter="all">Todos</button>
            </div>
            <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                <label class="explorer-toggle-label" title="Crea automáticamente un punto de restauración de Windows antes de instalar cualquier driver">
                    <input type="checkbox" class="junk-checkbox" id="cb-drv-restore-pt" ${state.drvCreateRestorePoint ? 'checked' : ''} />
                    <span>Punto de restauración al actualizar</span>
                </label>
                <input id="drv-search-input" class="search-input" type="text" placeholder="Buscar driver o VEN_..." value="${escapeHtml(state.drvQuery)}" />
            </div>
        </div>
    `;

    const rawGroups = res?.groups || [];
    const filteredGroups = rawGroups
        .map((g) => {
            const drivers = (g.drivers || []).filter((d) => {
                if (q) {
                    const hay = `${d.deviceName} ${d.manufacturer} ${d.hardwareId} ${d.infName} ${d.version}`.toLowerCase();
                    if (!hay.includes(q)) return false;
                }
                if (state.drvFilter === 'updates') return Boolean(d.updateAvailable);
                if (state.drvFilter === 'key') return d.isKeyDevice || d.updateAvailable;
                if (state.drvFilter === 'obsolete') return d.status === 'obsolete' || d.updateAvailable;
                return true;
            });
            return { ...g, drivers };
        })
        .filter((g) => g.drivers.length > 0);

    const groupsHtml =
        filteredGroups.length === 0
            ? `
                <div class="empty-state" style="height: 28vh;">
                    <h2>${state.drvFilter === 'updates' ? 'Todos tus drivers instalados están al día en Windows Update' : 'Sin drivers en este filtro'}</h2>
                    <p>${state.drvFilter === 'updates' ? 'También puedes revisar la pestaña Asistentes Oficiales arriba para utilidades directas de NVIDIA, AMD o Intel.' : 'Prueba cambiar el filtro a "Todos" o limpiar la búsqueda.'}</p>
                </div>
            `
            : filteredGroups
                  .map((g) => {
                      const expanded = state.drvExpanded.has(g.classId) || Boolean(q) || state.drvFilter === 'updates';
                      const groupUpdateIds = g.drivers
                          .filter((d) => d.updateAvailable && d.updateId)
                          .map((d) => d.updateId);
                      const groupUpdateBtn =
                          groupUpdateIds.length > 0
                              ? `<button class="btn btn-primary btn-install-driver" data-update-ids="${escapeHtml(groupUpdateIds.join(','))}" data-driver-label="${escapeHtml(g.classLabel)}">Actualizar ${escapeHtml(g.classLabel)} (${groupUpdateIds.length})</button>`
                              : '';

                      const rowsHtml = expanded
                          ? `
                              <div class="junk-items-list">
                                  ${g.drivers
                                      .map((d) => {
                                          const rowSt =
                                              (d.updateId && state.drvRowStatus[d.updateId]) ||
                                              (d.shortHardwareId && state.drvRowStatus[d.shortHardwareId]) ||
                                              null;
                                          const isDoneOk = Boolean(rowSt?.done && rowSt?.success);
                                          const isRunningRow = Boolean(rowSt && !rowSt.done);

                                          const tagCls = isDoneOk
                                              ? 'ok'
                                              : d.status === 'obsolete'
                                                ? 'obsolete'
                                                : d.status === 'aging'
                                                  ? 'review'
                                                  : d.status === 'ok'
                                                    ? 'ok'
                                                    : '';

                                          const statusBadgeText = isDoneOk ? 'Verificado / Al día ✓' : d.statusLabel;

                                          let actionBtnHtml = '';
                                          if (isDoneOk && d.updateAvailable) {
                                              actionBtnHtml = `<span class="safety-tag ok" style="padding: 2px 10px;">Actualizado ✓</span>`;
                                          } else if (d.updateAvailable && d.updateId) {
                                              const verHint = d.updateVersion ? ` v${d.updateVersion}` : '';
                                              const szHint = d.updateSize > 0 ? ` · ${formatBytes(d.updateSize)}` : '';
                                              actionBtnHtml = `
                                                  <button class="btn btn-primary btn-install-driver"
                                                          data-update-ids="${escapeHtml(d.updateId)}"
                                                          data-driver-label="${escapeHtml(d.deviceName)}"
                                                          title="${escapeHtml(d.updateTitle)}"
                                                          ${installBusy ? 'disabled' : ''}>
                                                      ${isRunningRow ? 'Instalando...' : `Actualizar aquí (${escapeHtml((verHint + szHint).trim() || 'WHQL')})`}
                                                  </button>
                                              `;
                                          } else if (d.isPhysical && d.shortHardwareId) {
                                              actionBtnHtml = `
                                                  <button class="btn btn-direct-check-drv"
                                                          data-hwid="${escapeHtml(d.hardwareId || '')}"
                                                          data-shorthw="${escapeHtml(d.shortHardwareId)}"
                                                          data-dname="${escapeHtml(d.deviceName)}"
                                                          data-dver="${escapeHtml(d.version || '')}"
                                                          data-ddate="${escapeHtml(d.date || '')}"
                                                          data-force="0"
                                                          title="Comprueba en Microsoft WHQL y si hay una versión más reciente la descarga e instala aquí mismo en Weight"
                                                          ${installBusy ? 'disabled' : ''}>
                                                      ${isRunningRow ? 'Buscando...' : 'Buscar / Actualizar aquí'}
                                                  </button>
                                              `;
                                          }

                                          const metaParts = [
                                              d.manufacturer || 'Fabricante',
                                              `v${d.version}`,
                                              d.isInboxDriver ? 'Controlador base integrado' : `${d.date} (${d.ageLabel})`,
                                              d.infName ? d.infName : '',
                                              d.isSigned ? 'WHQL ✓' : 'Sin firma',
                                          ].filter(Boolean);

                                          const inlineProgHtml = isRunningRow
                                              ? `
                                                  <div style="width:100%; margin-top:6px;">
                                                      <div class="sw-inline-prog-meta">
                                                          <span>${escapeHtml(rowSt.message || 'Descargando e instalando aquí en Weight...')}</span>
                                                          <span>${rowSt.percent || 0}%</span>
                                                      </div>
                                                      <div class="drv-progress-track">
                                                          <div class="drv-progress-fill" style="width:${Math.min(100, Math.max(5, rowSt.percent || 0))}%"></div>
                                                      </div>
                                                  </div>
                                              `
                                              : rowSt?.done && rowSt?.message && !d.updateAvailable
                                                ? `<div style="font-size:11px; color: ${rowSt.success ? '#10b981' : 'var(--danger)'}; margin-top:3px;">${escapeHtml(rowSt.message)}</div>`
                                                : '';

                                          return `
                                              <div class="junk-item-row" style="flex-direction:column; align-items:stretch;">
                                                  <div style="display:flex; align-items:center; justify-content:space-between; gap:12px;">
                                                      <div class="junk-item-meta" style="flex:1; min-width:0;">
                                                          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                                                              <span class="junk-item-name" style="font-weight:500;">${escapeHtml(d.deviceName)}</span>
                                                              ${
                                                                  d.updateAvailable && !isDoneOk
                                                                      ? `<span class="safety-tag review">Nueva WHQL${d.updateVersion ? ` v${escapeHtml(d.updateVersion)}` : ''}${d.updateVersionDate ? ` (${escapeHtml(d.updateVersionDate)})` : ''}</span>`
                                                                      : ''
                                                              }
                                                              <span class="safety-tag ${tagCls}">${escapeHtml(statusBadgeText)}</span>
                                                              ${
                                                                  d.shortHardwareId
                                                                      ? `<button class="hwid-pill" data-copy-hwid="${escapeHtml(d.hardwareId || d.shortHardwareId)}" title="Clic para copiar Hardware ID: ${escapeHtml(d.hardwareId)}">${escapeHtml(d.shortHardwareId)}</button>`
                                                                      : ''
                                                              }
                                                          </div>
                                                          <span class="junk-item-sub">
                                                              ${escapeHtml(metaParts.join(' · '))}${d.updateTitle && !isDoneOk ? ` → Disponible: ${escapeHtml(d.updateTitle)}` : ''}
                                                          </span>
                                                      </div>
                                                      <div class="junk-item-right">
                                                          ${actionBtnHtml}
                                                      </div>
                                                  </div>
                                                  ${inlineProgHtml}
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
                                              ${g.obsoleteCount > 0 ? `<span class="safety-tag obsolete">${g.obsoleteCount} antiguos</span>` : ''}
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

    return `
        <main class="main-content">
            <div class="junk-container">
                ${subTabsHtml}
                ${drvToastHtml}
                ${toolsBarHtml}
                ${kpiCardsHtml}

                <div class="junk-header">
                    <div>
                        <div class="junk-total-label">Centro de Drivers WHQL</div>
                        <div class="junk-total-value">${
                            allDiscoveredUpdateIds.length > 0
                                ? `${allDiscoveredUpdateIds.length} actualizaciones listas`
                                : state.drvCheckingOnline
                                  ? 'Buscando actualizaciones...'
                                  : 'Drivers al día'
                        }</div>
                        <div class="junk-total-sub">${res?.totalDrivers || 0} controladores auditados · ${probCount} errores de dispositivo</div>
                    </div>
                    <div class="junk-actions">
                        <button id="btn-open-wu-optional" class="btn btn-ghost" title="Abrir página nativa de Actualizaciones opcionales de Windows">
                            Windows Update
                        </button>
                        ${
                            allDiscoveredUpdateIds.length > 0
                                ? `
                                    <button id="btn-install-all-drivers" class="btn btn-primary" data-all-ids="${escapeHtml(allDiscoveredUpdateIds.join(','))}" ${installBusy ? 'disabled' : ''}>
                                        Actualizar todos aquí (${allDiscoveredUpdateIds.length})
                                    </button>
                                `
                                : ''
                        }
                    </div>
                </div>

                ${problemsBoxHtml}
                ${unmatchedBoxHtml}
                ${filterBarHtml}
                <div class="junk-list">${groupsHtml}</div>
            </div>
        </main>
    `;
}

export function renderUpdatesMain() {
    const subTabsHtml = `
        <div class="subtabs-row">
            <div class="subtabs">
                <button class="filter-pill ${state.updatesSubTab === 'software' ? 'active' : ''}" data-subtab="software">Software (winget)</button>
                <button class="filter-pill ${state.updatesSubTab === 'drivers' ? 'active' : ''}" data-subtab="drivers">Centro de Drivers</button>
            </div>
        </div>
    `;

    if (state.updatesSubTab === 'drivers') {
        return renderDriversSubView(subTabsHtml);
    }

    // ---- SOFTWARE SUBTAB ----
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

    const res = state.swResult;
    const toastHtml = state.swToast
        ? `
            <div class="junk-toast">
                <span>${escapeHtml(state.swToast)}</span>
                <button id="btn-dismiss-sw-toast" class="btn btn-ghost">✕</button>
            </div>
        `
        : '';

    if (res && res.wingetAvailable === false) {
        return `
            <main class="main-content">
                <div class="junk-container">
                    ${subTabsHtml}
                    ${toastHtml}
                    <div class="empty-state" style="height: 55vh; gap: 12px;">
                        <span style="color: var(--warn);">${icons.alert}</span>
                        <h2>Falta instalar winget (Windows Package Manager)</h2>
                        <p style="max-width:460px;">
                            Este equipo no tiene instalado el gestor oficial de paquetes de Microsoft (<strong>App Installer / winget</strong>).
                            Puedes instalarlo automáticamente ahora mismo o comprobarlo nuevamente.
                        </p>
                        <div style="display:flex; gap:8px; margin-top:4px;">
                            <button id="btn-install-winget-now" class="btn btn-primary" ${state.sysInstallingId ? 'disabled' : ''}>
                                ${state.sysInstallingId === 'winget' ? 'Instalando winget...' : 'Instalar winget automáticamente'}
                            </button>
                            <button id="btn-retry-sw" class="btn">Reintentar</button>
                        </div>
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
                    ${toastHtml}
                    <div class="empty-state" style="height: 55vh;">
                        <h2>No se pudo consultar el software</h2>
                        <p>${escapeHtml(state.swError)}</p>
                        <button id="btn-retry-sw" class="btn" style="margin-top: 8px;">Reintentar</button>
                    </div>
                </div>
            </main>
        `;
    }

    const items = res?.items || [];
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

    const busyAny = Boolean(state.swUpgradingId || state.swBatchRunning);
    const pendingItems = items.filter((it) => !(state.swItemStatus[it.id]?.done && state.swItemStatus[it.id]?.success));
    const selectedCount = pendingItems.filter((it) => state.swSelected.has(it.id)).length;
    const completedCount = items.length - pendingItems.length;

    const activeProg = state.swActiveProgress;
    const queueBannerHtml =
        busyAny && activeProg
            ? `
                <div class="drv-progress-card active">
                    <div class="drv-progress-top">
                        <div style="display:flex; align-items:center; gap:10px; min-width:0;">
                            <div class="spinner"></div>
                            <div style="min-width:0;">
                                <div class="junk-cat-title">
                                    ${
                                        activeProg.queueTotal > 1
                                            ? `Actualizando ${activeProg.queueIndex} de ${activeProg.queueTotal}: ${escapeHtml(activeProg.name || activeProg.id)}`
                                            : `Actualizando ${escapeHtml(activeProg.name || activeProg.id)}`
                                    }
                                </div>
                                <div class="junk-cat-desc" style="white-space:normal;">${escapeHtml(activeProg.message || 'Descargando e instalando en segundo plano...')}</div>
                            </div>
                        </div>
                        <div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
                            <span class="drv-pct-text">${activeProg.percent || 0}%</span>
                            <button id="btn-cancel-sw-upgrade" class="btn btn-ghost">Detener</button>
                        </div>
                    </div>
                    <div class="drv-progress-track">
                        <div class="drv-progress-fill" style="width:${Math.min(100, Math.max(5, activeProg.percent || 0))}%"></div>
                    </div>
                </div>
            `
            : '';

    const rowsHtml = items
        .map((it) => {
            const st = state.swItemStatus[it.id];
            const isDoneOk = Boolean(st?.done && st?.success);
            const isDoneErr = Boolean(st?.done && !st?.success);
            const isRunningNow = Boolean(st && !st.done && st.phase !== 'queued');
            const isQueued = Boolean(st && !st.done && st.phase === 'queued');
            const checked = state.swSelected.has(it.id) && !isDoneOk;

            let badgeHtml = `<span class="safety-tag ${it.status === 'obsolete' ? 'obsolete' : ''}">${escapeHtml(it.statusLabel)}</span>`;
            if (isDoneOk) {
                badgeHtml = `<span class="safety-tag ok">Actualizado ✓</span>`;
            } else if (isRunningNow) {
                badgeHtml = `<span class="safety-tag review">${st.percent || 0}%</span>`;
            } else if (isQueued) {
                badgeHtml = `<span class="safety-tag">En cola</span>`;
            } else if (isDoneErr) {
                badgeHtml = `<span class="safety-tag obsolete">Requiere atención</span>`;
            }

            const inlineProgHtml = isRunningNow
                ? `
                    <div class="sw-inline-prog">
                        <div class="sw-inline-prog-meta">
                            <span>${escapeHtml(st.message || 'Instalando silenciosamente...')}</span>
                            <span>${st.percent || 0}%</span>
                        </div>
                        <div class="drv-progress-track">
                            <div class="drv-progress-fill" style="width:${Math.min(100, Math.max(5, st.percent || 0))}%"></div>
                        </div>
                    </div>
                `
                : isDoneErr && st?.message
                  ? `<div class="sw-inline-prog"><span style="font-size:11px; color: var(--danger);">${escapeHtml(st.message)}</span></div>`
                  : '';

            const rightBtnHtml = isDoneOk
                ? `<span class="safety-tag ok" style="padding: 2px 10px;">Listo ✓</span>`
                : `
                    <button class="btn btn-upgrade-one" data-pkg-id="${escapeHtml(it.id)}" data-pkg-name="${escapeHtml(it.name)}" ${busyAny ? 'disabled' : ''}>
                        ${isRunningNow ? 'Instalando...' : 'Actualizar aquí'}
                    </button>
                `;

            return `
                <div class="sw-row ${isDoneOk ? 'done-ok' : ''}">
                    <div class="sw-row-top">
                        <label class="sw-row-left" style="cursor:${isDoneOk || busyAny ? 'default' : 'pointer'};">
                            <input type="checkbox" class="junk-checkbox sw-item-cb" data-sw-id="${escapeHtml(it.id)}" ${checked ? 'checked' : ''} ${isDoneOk || busyAny ? 'disabled' : ''} />
                            <div class="update-left">
                                <div class="junk-cat-title-row">
                                    <span class="junk-cat-title">${escapeHtml(it.name)}</span>
                                    ${badgeHtml}
                                </div>
                                <span class="ver-arrow">${escapeHtml(it.currentVer)} → <strong>${escapeHtml(it.availableVer)}</strong> · ${escapeHtml(it.id)}</span>
                            </div>
                        </label>
                        <div class="update-right">
                            ${rightBtnHtml}
                        </div>
                    </div>
                    ${inlineProgHtml}
                </div>
            `;
        })
        .join('');

    return `
        <main class="main-content">
            <div class="junk-container">
                ${subTabsHtml}
                ${queueBannerHtml}
                ${toastHtml}
                <div class="junk-header">
                    <div>
                        <div class="junk-total-label">Actualización silenciosa integrada · Sin asistentes externos</div>
                        <div class="junk-total-value">${pendingItems.length} pendientes${completedCount > 0 ? ` · ${completedCount} listas ✓` : ''}</div>
                        <div class="junk-total-sub">
                            Las aplicaciones se descargan e instalan en segundo plano aquí mismo dentro de Weight · ${formatDuration(res.elapsedMs)}
                        </div>
                    </div>
                    <div class="junk-actions">
                        <button id="btn-sw-toggle-all" class="btn btn-ghost" ${busyAny || pendingItems.length === 0 ? 'disabled' : ''}>
                            ${selectedCount === pendingItems.length ? 'Desmarcar todas' : 'Seleccionar todas'}
                        </button>
                        <button id="btn-upgrade-all" class="btn btn-primary" ${busyAny || selectedCount === 0 ? 'disabled' : ''}>
                            ${busyAny ? 'Actualizando en segundo plano...' : `Actualizar seleccionadas (${selectedCount})`}
                        </button>
                    </div>
                </div>
                <div class="junk-list">${rowsHtml}</div>
            </div>
        </main>
    `;
}

export function bindUpdatesEvents() {
    document.querySelectorAll('[data-subtab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const next = btn.dataset.subtab;
            if (next === state.updatesSubTab) return;
            state.updatesSubTab = next;
            if (next === 'software' && !state.swResult && !state.swScanning) runSoftwareCheck();
            else if (next === 'drivers' && !state.drvResult && !state.drvScanning) runDriversCheck();
            else triggerRender();
        });
    });

    const installWgBtn = document.getElementById('btn-install-winget-now');
    if (installWgBtn) installWgBtn.addEventListener('click', installWingetFromUpdatesTab);

    const retrySw = document.getElementById('btn-retry-sw');
    if (retrySw) retrySw.addEventListener('click', runSoftwareCheck);

    const dismissSwToast = document.getElementById('btn-dismiss-sw-toast');
    if (dismissSwToast) {
        dismissSwToast.addEventListener('click', () => {
            state.swToast = '';
            triggerRender();
        });
    }

    const cancelSwBtn = document.getElementById('btn-cancel-sw-upgrade');
    if (cancelSwBtn) {
        cancelSwBtn.addEventListener('click', () => {
            CancelSoftwareUpgrade().catch(() => {});
        });
    }

    const toggleAllSwBtn = document.getElementById('btn-sw-toggle-all');
    if (toggleAllSwBtn) {
        toggleAllSwBtn.addEventListener('click', () => {
            const pending = (state.swResult?.items || []).filter(
                (it) => !(state.swItemStatus[it.id]?.done && state.swItemStatus[it.id]?.success)
            );
            const allChecked = pending.every((it) => state.swSelected.has(it.id));
            if (allChecked) state.swSelected = new Set();
            else state.swSelected = new Set(pending.map((it) => it.id));
            triggerRender();
        });
    }

    document.querySelectorAll('.sw-item-cb').forEach((cb) => {
        cb.addEventListener('change', () => {
            const id = cb.dataset.swId;
            if (cb.checked) state.swSelected.add(id);
            else state.swSelected.delete(id);
            triggerRender();
        });
    });

    const upgradeAllBtn = document.getElementById('btn-upgrade-all');
    if (upgradeAllBtn) upgradeAllBtn.addEventListener('click', runUpgradeSelectedQueue);

    document.querySelectorAll('.btn-upgrade-one').forEach((btn) => {
        btn.addEventListener('click', () => runUpgradeOne(btn.dataset.pkgId, btn.dataset.pkgName));
    });

    // Drivers View Modes & Technician Tools
    const retryDrv = document.getElementById('btn-retry-drv');
    if (retryDrv) retryDrv.addEventListener('click', runDriversCheck);

    document.querySelectorAll('[data-drv-view]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const mode = btn.dataset.drvView;
            state.drvViewMode = mode;
            if (mode === 'store' && !state.drvStoreResult && !state.drvStoreLoading) {
                runDriverStoreScan();
            } else {
                triggerRender();
            }
        });
    });

    document.querySelectorAll('[data-drv-tool]').forEach((btn) => {
        btn.addEventListener('click', () => runDriverUtilityAction(btn.dataset.drvTool));
    });

    const devMgmtBtn = document.getElementById('btn-open-devmgmt');
    if (devMgmtBtn) devMgmtBtn.addEventListener('click', () => OpenDeviceManager().catch(() => {}));

    const wuOptBtn = document.getElementById('btn-open-wu-optional');
    if (wuOptBtn) wuOptBtn.addEventListener('click', () => OpenWindowsDriverSettings().catch(() => {}));

    const restorePtCb = document.getElementById('cb-drv-restore-pt');
    if (restorePtCb) {
        restorePtCb.addEventListener('change', () => {
            state.drvCreateRestorePoint = restorePtCb.checked;
        });
    }

    const drvSearch = document.getElementById('drv-search-input');
    if (drvSearch) {
        drvSearch.addEventListener('input', (e) => {
            state.drvQuery = e.target.value;
            triggerRender();
        });
    }

    document.querySelectorAll('[data-drv-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.drvFilter = btn.dataset.drvFilter;
            triggerRender();
        });
    });

    document.querySelectorAll('[data-copy-hwid]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const hwid = btn.dataset.copyHwid;
            navigator.clipboard.writeText(hwid).then(() => {
                state.drvToast = `Hardware ID copiado: ${hwid}`;
                triggerRender();
            });
        });
    });

    document.querySelectorAll('.btn-install-vendor').forEach((btn) => {
        btn.addEventListener('click', () =>
            runInstallVendorTool(btn.dataset.vendorId, btn.dataset.vendorName)
        );
    });

    document.querySelectorAll('.btn-launch-vendor').forEach((btn) => {
        btn.addEventListener('click', () => {
            LaunchLocalTool(btn.dataset.launch).catch(() => {});
        });
    });

    const installAllDrvBtn = document.getElementById('btn-install-all-drivers');
    if (installAllDrvBtn) {
        installAllDrvBtn.addEventListener('click', () => {
            const ids = (installAllDrvBtn.dataset.allIds || '').split(',').filter(Boolean);
            runInstallDriversLive(ids, 'todos los drivers disponibles');
        });
    }

    document.querySelectorAll('.btn-install-driver').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const ids = (btn.dataset.updateIds || '').split(',').filter(Boolean);
            runInstallDriversLive(ids, btn.dataset.driverLabel || 'hardware');
        });
    });

    document.querySelectorAll('.btn-direct-check-drv').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            runSingleDeviceDirectCheckAndInstall({
                hardwareId: btn.dataset.hwid || '',
                shortHardwareId: btn.dataset.shorthw || '',
                deviceName: btn.dataset.dname || 'Dispositivo',
                currentVersion: btn.dataset.dver || '',
                currentDate: btn.dataset.ddate || '',
                forceReinstall: btn.dataset.force === '1',
            });
        });
    });

    document.querySelectorAll('[data-toggle-drv-group]').forEach((hdr) => {
        hdr.addEventListener('click', (e) => {
            if (e.target.closest('button')) return;
            const id = hdr.dataset.toggleDrvGroup;
            if (state.drvExpanded.has(id)) state.drvExpanded.delete(id);
            else state.drvExpanded.add(id);
            triggerRender();
        });
    });

    const dismissDrvToast = document.getElementById('btn-dismiss-drv-toast');
    if (dismissDrvToast) {
        dismissDrvToast.addEventListener('click', () => {
            state.drvToast = '';
            triggerRender();
        });
    }

    const dismissDrvProg = document.getElementById('btn-dismiss-drv-prog');
    if (dismissDrvProg) {
        dismissDrvProg.addEventListener('click', () => {
            state.drvInstallProgress = null;
            triggerRender();
        });
    }

    // DriverStore Cleaner events
    const rescanStoreBtn = document.getElementById('btn-rescan-drvstore');
    if (rescanStoreBtn) rescanStoreBtn.addEventListener('click', runDriverStoreScan);

    const cleanStoreBtn = document.getElementById('btn-clean-drvstore');
    if (cleanStoreBtn) cleanStoreBtn.addEventListener('click', executeDriverStoreClean);

    document.querySelectorAll('.drv-store-cb').forEach((cb) => {
        cb.addEventListener('change', () => {
            const inf = cb.dataset.inf;
            if (cb.checked) state.drvStoreSelected.add(inf);
            else state.drvStoreSelected.delete(inf);
            triggerRender();
        });
    });
}
