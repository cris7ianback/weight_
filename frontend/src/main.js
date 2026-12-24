import './style.css';
import {
    CancelScan,
    OpenInExplorer,
    OpenURL,
    GetHardware,
    ConsumeInitialScanPath,
    GetSavedSnapshots,
} from '../wailsjs/go/main/App';
import { EventsOn } from '../wailsjs/runtime/runtime';
import { PAGE_SIZE, state, registerRender } from './state';
import { applyTheme, escapeHtml, formatBytes, formatNumber, icons } from './utils';
import {
    renderHomeMain,
    bindHomeEvents,
    runSystemDiagnostics,
    checkSelfUpdateQuietly,
} from './views/home';
import {
    loadDrives,
    beginScan,
    navigateToFolder,
    pickCustomFolder,
    renderNavBar,
    renderDisksMain,
    bindDisksEvents,
} from './views/disks';
import {
    runDuplicatesScan,
    renderDuplicatesMain,
    bindDuplicatesEvents,
} from './views/duplicates';
import {
    runJunkScan,
    runDevProjectsScan,
    runSystemSpaceCheck,
    renderJunkMain,
    bindJunkEvents,
} from './views/junk';
import {
    runAppsCheck,
    runStoreAppsCheck,
    runStartupCheck,
    renderAppsMain,
    bindAppsEvents,
} from './views/apps';
import {
    runSoftwareCheck,
    runDriversCheck,
    runDriverStoreScan,
    renderUpdatesMain,
    bindUpdatesEvents,
} from './views/updates';
import {
    syncProcTimer,
    runHardwareCheck,
    runProcessesCheck,
    runPortsCheck,
    renderHardwareMain,
    bindHardwareEvents,
} from './views/hardware';

applyTheme();

export function switchToTab(next) {
    if (!next) return;
    state.activeTab = next;
    state.contextMenu = null;
    syncProcTimer();

    if (next === 'junk') {
        if (state.junkSubTab === 'caches' && !state.junkResult && !state.junkScanning) runJunkScan();
        else if (state.junkSubTab === 'dev' && !state.devResult && !state.devScanning) runDevProjectsScan();
        else if (state.junkSubTab === 'system' && !state.sysSpaceResult && !state.sysSpaceLoading) runSystemSpaceCheck();
        else render();
    } else if (next === 'apps') {
        if (state.appsSubTab === 'startup' && !state.startupResult && !state.startupLoading) runStartupCheck();
        else if (state.appsSubTab === 'store' && !state.storeResult && !state.storeLoading) runStoreAppsCheck();
        else if (!state.appsResult && !state.appsLoading) runAppsCheck();
        else render();
    } else if (next === 'duplicates' && state.view && !state.dupResult && !state.dupScanning && !state.scanning) {
        runDuplicatesScan();
    } else if (next === 'updates') {
        if (state.updatesSubTab === 'software' && !state.swResult && !state.swScanning) runSoftwareCheck();
        else if (state.updatesSubTab === 'drivers' && !state.drvResult && !state.drvScanning) runDriversCheck();
        else render();
    } else if (next === 'hardware') {
        if (state.hwSubTab === 'processes' && !state.procResult && !state.procLoading) runProcessesCheck();
        else if (state.hwSubTab === 'ports' && !state.portsResult && !state.portsLoading) runPortsCheck();
        else if (state.hwSubTab === 'specs' && !state.hwResult && !state.hwLoading) runHardwareCheck();
        else render();
    } else {
        render();
    }
}

function renderTopbar() {
    const showDrives =
        state.activeTab === 'disks' || (state.activeTab === 'duplicates' && !state.view);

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
    if (state.activeTab === 'home') {
        const hasWarn = (state.sysDiag?.missingCritical || 0) > 0;
        rightActions = `
            <button id="btn-top-diag" class="btn ${hasWarn ? 'btn-warn-outline' : 'btn-ghost'}">
                ${hasWarn ? `${icons.alert} Faltan librerías (${state.sysDiag.missingCritical})` : 'Sistema OK'}
            </button>
        `;
    } else if (state.activeTab === 'disks') {
        rightActions = `
            ${state.selectedRoot ? `<button id="btn-rescan" class="btn btn-ghost" ${state.scanning ? 'disabled' : ''}>Re-escanear</button>` : ''}
            <button id="btn-pick-folder" class="btn" ${state.scanning ? 'disabled' : ''}>Elegir carpeta</button>
        `;
    } else if (state.activeTab === 'duplicates') {
        rightActions = state.view
            ? `<button id="btn-rescan-dups" class="btn" ${state.dupScanning || state.dupCleaning || state.scanning ? 'disabled' : ''}>Re-analizar</button>`
            : `<button id="btn-pick-folder" class="btn" ${state.scanning ? 'disabled' : ''}>Elegir carpeta</button>`;
    } else if (state.activeTab === 'junk') {
        const busy = state.junkScanning || state.junkCleaning || state.devScanning || state.devCleaning || state.sysSpaceLoading;
        rightActions = `<button id="btn-rescan-junk" class="btn" ${busy ? 'disabled' : ''}>Re-analizar</button>`;
    } else if (state.activeTab === 'apps') {
        rightActions = `<button id="btn-rescan-apps" class="btn" ${state.appsLoading || state.storeLoading || state.startupLoading ? 'disabled' : ''}>Actualizar lista</button>`;
    } else if (state.activeTab === 'updates') {
        const busy = state.swScanning || state.drvScanning || Boolean(state.swUpgradingId);
        rightActions = `<button id="btn-rescan-updates" class="btn" ${busy ? 'disabled' : ''}>Re-analizar</button>`;
    } else {
        const busy = state.hwLoading || state.procLoading || state.portsLoading;
        rightActions = `<button id="btn-rescan-hw" class="btn" ${busy ? 'disabled' : ''}>Actualizar</button>`;
    }

    const homeDot =
        (state.sysDiag?.missingCritical || 0) > 0
            ? '<span class="tab-dot warn"></span>'
            : state.appUpdate?.updateAvailable
              ? '<span class="tab-dot ok"></span>'
              : '';

    return `
        <header class="topbar">
            <div class="topbar-row">
                <div class="topbar-left">
                    <button id="btn-brand-home" class="brand-btn" title="Ir a Inicio">
                        <span class="brand-icon">${icons.logo}</span>
                        <span class="brand-title">Weight</span>
                    </button>
                    <nav class="mode-tabs">
                        <button class="mode-tab ${state.activeTab === 'home' ? 'active' : ''}" data-tab="home">Inicio${homeDot}</button>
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
    if (state.activeTab !== 'disks' && state.activeTab !== 'duplicates') return '';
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

function render() {
    const app = document.querySelector('#app');
    const activeEl = document.activeElement;
    const preserveIds = new Set([
        'search-input',
        'apps-search-input',
        'store-search-input',
        'proc-search-input',
        'ports-search-input',
        'drv-search-input',
    ]);
    const activeInputId = activeEl && preserveIds.has(activeEl.id) ? activeEl.id : '';
    const selStart = activeInputId ? activeEl.selectionStart : 0;
    const selEnd = activeInputId ? activeEl.selectionEnd : 0;

    let bodyHtml = '';
    if (state.activeTab === 'home') bodyHtml = renderHomeMain();
    else if (state.activeTab === 'disks') bodyHtml = renderDisksMain();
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

    bindGlobalAndViewEvents();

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

registerRender(render);

function bindGlobalAndViewEvents() {
    const brandHome = document.getElementById('btn-brand-home');
    if (brandHome) brandHome.addEventListener('click', () => switchToTab('home'));

    document.querySelectorAll('.mode-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
            const next = btn.dataset.tab;
            if (next !== state.activeTab) switchToTab(next);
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

    const topDiag = document.getElementById('btn-top-diag');
    if (topDiag) {
        topDiag.addEventListener('click', () => {
            state.showDiagModal = true;
            render();
        });
    }

    document.querySelectorAll('.drive-pill').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!state.scanning) beginScan(btn.dataset.drive);
        });
    });

    const pickBtn = document.getElementById('btn-pick-folder');
    if (pickBtn) pickBtn.addEventListener('click', () => pickCustomFolder(false));

    const rescanBtn = document.getElementById('btn-rescan');
    if (rescanBtn) rescanBtn.addEventListener('click', () => beginScan(state.selectedRoot));

    const rescanDupsBtn = document.getElementById('btn-rescan-dups');
    if (rescanDupsBtn) rescanDupsBtn.addEventListener('click', runDuplicatesScan);

    const rescanJunkBtn = document.getElementById('btn-rescan-junk');
    if (rescanJunkBtn) {
        rescanJunkBtn.addEventListener('click', () => {
            if (state.junkSubTab === 'dev') runDevProjectsScan(state.devCustomRoot);
            else if (state.junkSubTab === 'system') runSystemSpaceCheck();
            else runJunkScan();
        });
    }

    const rescanAppsBtn = document.getElementById('btn-rescan-apps');
    if (rescanAppsBtn) {
        rescanAppsBtn.addEventListener('click', () => {
            if (state.appsSubTab === 'startup') runStartupCheck();
            else if (state.appsSubTab === 'store') runStoreAppsCheck();
            else runAppsCheck();
        });
    }

    const rescanUpdatesBtn = document.getElementById('btn-rescan-updates');
    if (rescanUpdatesBtn) {
        rescanUpdatesBtn.addEventListener('click', () => {
            if (state.updatesSubTab === 'software') runSoftwareCheck();
            else if (state.drvViewMode === 'store') runDriverStoreScan();
            else runDriversCheck();
        });
    }

    const rescanHwBtn = document.getElementById('btn-rescan-hw');
    if (rescanHwBtn) {
        rescanHwBtn.addEventListener('click', () => {
            if (state.hwSubTab === 'processes') runProcessesCheck();
            else if (state.hwSubTab === 'ports') runPortsCheck();
            else runHardwareCheck();
        });
    }

    // Shared Explorer & External URL buttons
    document.querySelectorAll('.explorer-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            OpenInExplorer(btn.dataset.open).catch((err) => console.error(err));
        });
    });

    document.querySelectorAll('[data-url]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            OpenURL(btn.dataset.url).catch((err) => console.error(err));
        });
    });

    if (state.activeTab === 'home') bindHomeEvents(switchToTab);
    else if (state.activeTab === 'disks') bindDisksEvents();
    else if (state.activeTab === 'duplicates') bindDuplicatesEvents();
    else if (state.activeTab === 'junk') bindJunkEvents();
    else if (state.activeTab === 'apps') bindAppsEvents();
    else if (state.activeTab === 'updates') bindUpdatesEvents();
    else if (state.activeTab === 'hardware') bindHardwareEvents();
}

window.addEventListener('click', (e) => {
    if (state.contextMenu && !e.target.closest('#disk-context-menu')) {
        state.contextMenu = null;
        render();
    }
});

window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        if (state.contextMenu || state.showDiagModal) {
            state.contextMenu = null;
            state.showDiagModal = false;
            render();
            return;
        }
    }
    if (state.activeTab !== 'disks') return;
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (
        (e.key === 'Backspace' || (e.altKey && e.key === 'ArrowUp')) &&
        state.view &&
        state.view.parentPath &&
        !state.scanning
    ) {
        e.preventDefault();
        navigateToFolder(state.view.parentPath);
    }
});

EventsOn('scan:progress', (progress) => {
    if (!state.scanning) return;
    state.progress = progress;
    if (state.activeTab !== 'disks' && state.activeTab !== 'duplicates') return;
    const banner = document.querySelector('.scan-banner');
    if (banner) {
        banner.outerHTML = renderScanBanner();
        const cancelBtn = document.getElementById('btn-cancel-scan');
        if (cancelBtn) cancelBtn.addEventListener('click', () => CancelScan());
    } else {
        render();
    }
});

EventsOn('scan:complete', async (view) => {
    state.scanning = false;
    state.progress = null;
    state.view = view;
    state.visibleLimit = PAGE_SIZE;
    GetSavedSnapshots()
        .then((snaps) => {
            if (snaps) state.savedSnapshots = snaps;
        })
        .catch(() => {});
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

EventsOn('driver:install-progress', (prog) => {
    state.drvInstallProgress = prog;
    if (prog && prog.targetId) {
        state.drvRowStatus[prog.targetId] = prog;
    }
    if (state.activeTab === 'updates' && state.updatesSubTab === 'drivers') {
        render();
    }
});

EventsOn('software:upgrade-progress', (prog) => {
    if (!prog || !prog.id) return;
    state.swActiveProgress = prog;
    state.swItemStatus[prog.id] = prog;
    if (prog.done && prog.success) {
        state.swSelected.delete(prog.id);
    }
    if (state.activeTab === 'updates') {
        render();
    }
});

// Initial bootstrap
render();
loadDrives();
runSystemDiagnostics(true);
checkSelfUpdateQuietly();

// Check if launched with a folder path from Windows Explorer context menu
ConsumeInitialScanPath()
    .then((initialFolder) => {
        if (initialFolder) {
            state.activeTab = 'disks';
            beginScan(initialFolder);
        }
    })
    .catch(() => {});

// Pre-warm live metrics, apps, and hardware smoothly in background
setTimeout(() => {
    runProcessesCheck(true);
    if (!state.appsResult) runAppsCheck(true);
    if (!state.startupResult) runStartupCheck(true);
    if (!state.hwResult) {
        GetHardware()
            .then((res) => {
                if (res && !state.hwResult) {
                    state.hwResult = res;
                    if (state.activeTab === 'hardware' || state.activeTab === 'home') render();
                }
            })
            .catch(() => {});
    }
}, 320);
