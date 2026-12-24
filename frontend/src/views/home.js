import {
    CheckSystemDiagnostics,
    InstallDependency,
    ToggleExplorerMenu,
    RestartAsAdmin,
    CheckAppUpdate,
    InstallAppUpdate,
    GetSavedSnapshots,
    OpenURL,
    ScanJunk,
    CleanJunk,
    AnalyzeDriverStore,
    CleanDriverStorePackages,
} from '../../wailsjs/go/main/App';
import { state, triggerRender } from '../state';
import {
    formatBytes,
    formatRelativeTime,
    escapeHtml,
    icons,
} from '../utils';
import { beginScan, pickCustomFolder, loadDrives } from './disks';

export async function runSystemDiagnostics(silent = false) {
    if (!silent) {
        state.sysDiagLoading = true;
        triggerRender();
    }
    try {
        const [diag, snaps] = await Promise.all([
            CheckSystemDiagnostics(),
            GetSavedSnapshots().catch(() => ({})),
        ]);
        state.sysDiag = diag;
        state.savedSnapshots = snaps || {};
    } catch (err) {
        console.error('Error comprobando sistema:', err);
    } finally {
        state.sysDiagLoading = false;
        triggerRender();
    }
}

export async function checkSelfUpdateQuietly() {
    try {
        const upd = await CheckAppUpdate();
        if (upd) {
            state.appUpdate = upd;
            if (upd.updateAvailable) triggerRender();
        }
    } catch (_) {}
}

export async function handleInstallDependency(depId, depName) {
    if (!depId || state.sysInstallingId) return;
    state.sysInstallingId = depId;
    state.sysToast = '';
    triggerRender();
    try {
        const res = await InstallDependency(depId);
        state.sysToast = `${depName}: ${res.message}`;
        await runSystemDiagnostics(true);
    } catch (err) {
        state.sysToast = `Error instalando ${depName}: ${err}`;
    } finally {
        state.sysInstallingId = '';
        triggerRender();
    }
}

export async function handleToggleExplorerMenu(enable) {
    state.sysToast = '';
    try {
        const res = await ToggleExplorerMenu(enable);
        state.sysToast = res.message;
        await runSystemDiagnostics(true);
    } catch (err) {
        state.sysToast = `Error configurando menú contextual: ${err}`;
        triggerRender();
    }
}

export async function handleRestartAdmin() {
    try {
        const res = await RestartAsAdmin();
        if (!res.success) {
            state.sysToast = res.message;
            triggerRender();
        }
    } catch (err) {
        state.sysToast = `No se pudo elevar permisos: ${err}`;
        triggerRender();
    }
}

export async function handleSelfUpdate() {
    if (!state.appUpdate || state.appUpdating) return;
    state.appUpdating = true;
    triggerRender();
    try {
        const res = await InstallAppUpdate(
            state.appUpdate.installerUrl || '',
            state.appUpdate.portableUrl || '',
            state.appUpdate.releaseUrl || ''
        );
        state.sysToast = res.message;
    } catch (err) {
        state.sysToast = `Error actualizando Weight: ${err}`;
    } finally {
        state.appUpdating = false;
        triggerRender();
    }
}

export async function runQuickCleanScan() {
    if (state.quickCleanScanning || state.quickCleanRunning) return;
    state.quickCleanScanning = true;
    state.quickCleanToast = '';
    triggerRender();
    try {
        const [junkRes, drvStoreRes] = await Promise.all([
            ScanJunk().catch(() => null),
            AnalyzeDriverStore().catch(() => null),
        ]);
        const safePaths = [];
        let emptyRB = false;
        let safeJunkBytes = 0;
        for (const cat of junkRes?.categories || []) {
            if (cat.safety !== 'safe') continue;
            for (const it of cat.items || []) {
                safeJunkBytes += it.size || 0;
                if (it.path === 'recycle://all') emptyRB = true;
                else safePaths.push(it.path);
            }
        }
        const unusedInfs = (drvStoreRes?.packages || [])
            .filter((p) => !p.inUse)
            .map((p) => p.publishedName);
        const driverBytes = drvStoreRes?.reclaimableBytes || 0;

        state.quickCleanPreview = {
            safeJunkPaths: safePaths,
            emptyRecycleBin: emptyRB,
            safeJunkBytes,
            unusedDriverInfs: unusedInfs,
            driverBytes,
            totalBytes: safeJunkBytes + driverBytes,
        };
    } catch (err) {
        state.quickCleanToast = `Error analizando limpieza rápida: ${err}`;
    } finally {
        state.quickCleanScanning = false;
        triggerRender();
    }
}

export async function executeQuickClean() {
    const prev = state.quickCleanPreview;
    if (!prev || state.quickCleanRunning) return;
    state.quickCleanRunning = true;
    state.quickCleanToast = '';
    triggerRender();
    try {
        let freed = 0;
        if (prev.safeJunkPaths.length > 0 || prev.emptyRecycleBin) {
            const jRes = await CleanJunk({
                paths: prev.safeJunkPaths,
                emptyRecycleBin: prev.emptyRecycleBin,
                sendToRecycleBin: true,
            });
            freed += jRes?.freedBytes || 0;
        }
        if (prev.unusedDriverInfs.length > 0) {
            const dRes = await CleanDriverStorePackages(prev.unusedDriverInfs).catch(() => null);
            if (dRes?.success) freed += prev.driverBytes;
        }
        state.quickCleanPreview = null;
        state.quickCleanToast = `Limpieza 1-Clic completada: se liberaron ~${formatBytes(freed)}.`;
        await loadDrives();
    } catch (err) {
        state.quickCleanToast = `Error en limpieza rápida: ${err}`;
    } finally {
        state.quickCleanRunning = false;
        triggerRender();
    }
}

export function renderDiagnosticsModal() {
    if (!state.showDiagModal) return '';
    const diag = state.sysDiag;
    const items = diag?.items || [];

    const rowsHtml = items
        .map((it) => {
            const isInstalling = state.sysInstallingId === it.id;
            const badgeCls = it.installed ? 'ok' : it.status === 'missing' ? 'obsolete' : 'review';
            const badgeText = it.installed
                ? `Instalado${it.version && it.version !== 'Instalado' ? ` · ${it.version}` : ''}`
                : it.status === 'missing'
                  ? 'Falta instalar'
                  : 'Opcional';

            const actionBtn =
                !it.installed && it.canAutoInstall
                    ? `<button class="btn btn-primary btn-install-dep" data-dep-id="${escapeHtml(it.id)}" data-dep-name="${escapeHtml(it.name)}" ${state.sysInstallingId ? 'disabled' : ''}>
                        ${isInstalling ? 'Instalando...' : escapeHtml(it.actionLabel || 'Instalar')}
                       </button>`
                    : it.officialUrl
                      ? `<button class="link-btn" data-url="${escapeHtml(it.officialUrl)}">Sitio oficial ${icons.external}</button>`
                      : '';

            return `
                <div class="diag-modal-item">
                    <div class="diag-modal-info">
                        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                            <span class="junk-cat-title">${escapeHtml(it.name)}</span>
                            <span class="safety-tag ${badgeCls}">${escapeHtml(badgeText)}</span>
                        </div>
                        <div class="junk-cat-desc" style="white-space:normal;">${escapeHtml(it.description)}</div>
                        <div style="font-size:11px; color: var(--text-muted); margin-top:2px;">Uso: ${escapeHtml(it.requiredFor)}</div>
                    </div>
                    <div style="flex-shrink:0; display:flex; align-items:center; gap:8px;">
                        ${actionBtn}
                    </div>
                </div>
            `;
        })
        .join('');

    return `
        <div class="modal-backdrop" id="diag-modal-backdrop">
            <div class="modal-card modal-card-wide">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:12px;">
                    <div>
                        <h3>Estado del Sistema y Librerías</h3>
                        <p style="margin-top:2px;">Comprobación de herramientas base de Windows requeridas por Weight y tus programas.</p>
                    </div>
                    <button id="btn-close-diag-modal" class="btn btn-ghost">✕</button>
                </div>

                ${
                    state.sysToast
                        ? `<div class="junk-toast"><span>${escapeHtml(state.sysToast)}</span></div>`
                        : ''
                }

                <div class="diag-modal-list">
                    ${rowsHtml}
                </div>

                <div class="diag-modal-footer">
                    <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                        <span class="safety-tag ${diag?.isAdmin ? 'ok' : ''}">
                            ${diag?.isAdmin ? 'Modo Administrador activo' : 'Modo Usuario estándar'}
                        </span>
                        ${
                            !diag?.isAdmin
                                ? `<button id="btn-restart-admin" class="btn btn-ghost">Reiniciar como Administrador</button>`
                                : ''
                        }
                    </div>
                    <div style="display:flex; gap:8px;">
                        <button id="btn-check-self-update" class="btn btn-ghost">Buscar actualización de Weight</button>
                        <button id="btn-refresh-diag" class="btn" ${state.sysDiagLoading ? 'disabled' : ''}>Volver a comprobar</button>
                        <button id="btn-close-diag-modal-2" class="btn btn-primary">Cerrar</button>
                    </div>
                </div>
            </div>
        </div>
    `;
}

export function renderHomeMain() {
    const hw = state.hwResult;
    const proc = state.procResult;
    const diag = state.sysDiag;
    const upd = state.appUpdate;

    const pcTitle = hw
        ? `${hw.computerName || 'Mi PC'}${hw.systemModel && hw.systemModel !== 'System Product Name' ? ` · ${hw.systemVendor || ''} ${hw.systemModel}`.trim() : ''}`
        : 'Tu equipo Windows';

    const osSubtitle = hw
        ? `${hw.osName || 'Windows'} (Build ${hw.osBuild || hw.osVersion || '—'})${hw.uptimeLabel ? ` · Encendido ${hw.uptimeLabel}` : ''}`
        : 'Analizador de espacio, limpieza segura y mantenimiento del sistema';

    const totalRam = proc?.totalRamBytes || hw?.totalRam || 0;
    const usedRam = proc?.usedRamBytes || hw?.usedRam || 0;
    const ramPct = totalRam > 0 ? Math.round((usedRam / totalRam) * 100) : 0;
    const cpuPct = proc ? proc.cpuPercent : hw?.cpu?.loadPercent >= 0 ? hw.cpu.loadPercent : null;
    const appsCount = state.appsResult?.totalCount || 0;

    // Self-update banner
    const updateBannerHtml =
        upd && upd.updateAvailable
            ? `
                <div class="home-alert-banner update">
                    <div class="home-alert-left">
                        <span class="home-alert-dot ok"></span>
                        <div>
                            <div class="home-alert-title">Nueva versión de Weight disponible (${escapeHtml(upd.latestVersion)})</div>
                            <div class="home-alert-sub">Estás usando ${escapeHtml(upd.currentVersion)}. Descarga e instala las últimas mejoras con un clic.</div>
                        </div>
                    </div>
                    <button id="btn-self-update" class="btn btn-primary" ${state.appUpdating ? 'disabled' : ''}>
                        ${state.appUpdating ? 'Descargando...' : 'Actualizar Weight'}
                    </button>
                </div>
            `
            : '';

    // Missing critical dependencies banner (winget, VC++, WebView2, etc.)
    const missingItems = (diag?.items || []).filter((it) => !it.installed && it.status === 'missing');
    const missingBannerHtml =
        missingItems.length > 0
            ? `
                <div class="home-alert-banner warn">
                    <div class="home-alert-left">
                        <span class="home-alert-icon">${icons.alert}</span>
                        <div>
                            <div class="home-alert-title">
                                ${missingItems.length === 1 ? `Falta instalar ${escapeHtml(missingItems[0].name)}` : `Faltan ${missingItems.length} componentes recomendados en tu sistema`}
                            </div>
                            <div class="home-alert-sub">
                                ${escapeHtml(missingItems.map((m) => m.description).join(' '))}
                            </div>
                        </div>
                    </div>
                    <div style="display:flex; gap:8px; flex-shrink:0; flex-wrap:wrap;">
                        ${missingItems
                            .filter((m) => m.canAutoInstall)
                            .map(
                                (m) => `
                                <button class="btn btn-primary btn-install-dep" data-dep-id="${escapeHtml(m.id)}" data-dep-name="${escapeHtml(m.name)}" ${state.sysInstallingId ? 'disabled' : ''}>
                                    ${state.sysInstallingId === m.id ? 'Instalando...' : escapeHtml(m.actionLabel || 'Instalar')}
                                </button>
                            `
                            )
                            .join('')}
                        <button id="btn-open-diag" class="btn">Ver detalles</button>
                    </div>
                </div>
            `
            : '';

    const sysToastHtml = state.sysToast
        ? `
            <div class="junk-toast">
                <span>${escapeHtml(state.sysToast)}</span>
                <button id="btn-dismiss-sys-toast" class="btn btn-ghost">✕</button>
            </div>
        `
        : '';

    // System dependencies status chips
    const depChipsHtml = diag
        ? (diag.items || [])
              .map((it) => {
                  const cls = it.installed ? 'ok' : it.status === 'missing' ? 'warn' : 'muted';
                  const symbol = it.installed ? '✓' : it.status === 'missing' ? '!' : '○';
                  return `
                      <button class="dep-chip ${cls}" data-open-diag="1" title="${escapeHtml(it.description)}">
                          <span class="dep-chip-sym">${symbol}</span>
                          <span>${escapeHtml(it.id === 'winget' ? 'winget' : it.id === 'vcredist' ? 'VC++ 2015–2022' : it.id === 'webview2' ? 'WebView2' : it.id === 'dotnet' ? '.NET Runtime' : 'PowerShell')}</span>
                      </button>
                  `;
              })
              .join('')
        : '<span style="font-size:12px; color: var(--text-muted);">Verificando librerías del sistema...</span>';

    // Drive cards
    const drivesCardsHtml = state.drives
        .map((d) => {
            const pct = Math.min(100, Math.max(0, d.usedPercent || 0));
            const lvlCls = pct >= 88 ? 'critical' : pct >= 72 ? 'warn' : 'normal';
            const normKey = d.path.toLowerCase();
            const snap = state.savedSnapshots?.[normKey];
            const snapHint = snap?.timestamp
                ? `Último escaneo ${formatRelativeTime(snap.timestamp)}`
                : 'Listo para analizar';

            return `
                <div class="home-drive-card" data-home-drive="${escapeHtml(d.path)}">
                    <div class="home-drive-top">
                        <div class="home-drive-id">
                            <span class="home-drive-icon">${icons.drive}</span>
                            <div>
                                <div class="home-drive-title">${escapeHtml(d.label)} <span class="home-drive-letter">(${escapeHtml(d.path.replace('\\', ''))})</span></div>
                                <div class="home-drive-type">${escapeHtml(d.driveType)} · ${escapeHtml(snapHint)}</div>
                            </div>
                        </div>
                        <span class="home-drive-pct ${lvlCls}">${pct.toFixed(0)}%</span>
                    </div>

                    <div class="home-drive-bar-track">
                        <div class="home-drive-bar-fill ${lvlCls}" style="width: ${pct.toFixed(1)}%"></div>
                    </div>

                    <div class="home-drive-bottom">
                        <span><strong>${formatBytes(d.freeBytes)}</strong> disponibles</span>
                        <span style="color: var(--text-muted);">${formatBytes(d.usedBytes)} / ${formatBytes(d.totalBytes)}</span>
                    </div>
                </div>
            `;
        })
        .join('');

    const junkHint = state.junkResult
        ? `${formatBytes(state.junkResult.totalSize)} recuperables detectados`
        : 'Temporales, Papelera, navegadores y cachés de juegos';

    const swHint = state.swResult
        ? state.swResult.totalOutdated > 0
            ? `${state.swResult.totalOutdated} actualizaciones disponibles`
            : 'Todo el software al día'
        : 'Actualiza programas con winget y drivers WHQL';

    return `
        <main class="main-content">
            <div class="home-container">
                ${updateBannerHtml}
                ${missingBannerHtml}
                ${sysToastHtml}

                <!-- Hero Card -->
                <section class="home-hero">
                    <div class="home-hero-main">
                        <div class="home-hero-badge-row">
                            <span class="home-version-pill">Weight v${escapeHtml(diag?.appVersion || '1.2.0')}</span>
                            ${diag?.isAdmin ? '<span class="home-version-pill accent">Administrador</span>' : ''}
                        </div>
                        <h1 class="home-hero-title">${escapeHtml(pcTitle)}</h1>
                        <p class="home-hero-sub">${escapeHtml(osSubtitle)}</p>
                    </div>

                    <div class="home-metrics-row">
                        <div class="home-metric-box" data-goto-tab="hardware" data-goto-sub="processes" title="Ver procesos en vivo">
                            <span class="home-metric-label">CPU</span>
                            <span class="home-metric-val">${cpuPct !== null && cpuPct !== undefined ? `${cpuPct}%` : '—'}</span>
                        </div>
                        <div class="home-metric-box" data-goto-tab="hardware" data-goto-sub="processes" title="Ver uso de memoria RAM">
                            <span class="home-metric-label">RAM (${ramPct || 0}%)</span>
                            <span class="home-metric-val">${totalRam > 0 ? `${formatBytes(usedRam)}` : '—'}</span>
                        </div>
                        <div class="home-metric-box" data-goto-tab="apps" data-goto-sub="installed" title="Gestionar programas instalados">
                            <span class="home-metric-label">Programas</span>
                            <span class="home-metric-val">${appsCount > 0 ? appsCount : '—'}</span>
                        </div>
                    </div>
                </section>

                <!-- System Libraries & Explorer Menu Bar -->
                <section class="home-sysbar">
                    <div class="home-sysbar-left">
                        <span class="home-sysbar-label">${icons.shield} Entorno:</span>
                        <div class="dep-chips-wrap">
                            ${depChipsHtml}
                        </div>
                    </div>
                    <div class="home-sysbar-right">
                        <label class="explorer-toggle-label" title="Agrega 'Analizar espacio con Weight' al hacer clic derecho sobre cualquier carpeta en el Explorador de Windows">
                            <span>Menú clic derecho Explorer</span>
                            <span class="switch">
                                <input type="checkbox" id="cb-explorer-menu" ${diag?.explorerMenuEnabled ? 'checked' : ''} />
                                <span class="switch-slider"></span>
                            </span>
                        </label>
                        <button id="btn-open-diag-bar" class="btn btn-ghost">Diagnóstico</button>
                    </div>
                </section>

                <!-- Storage Units -->
                <section class="home-section">
                    <div class="home-section-header">
                        <div>
                            <h2 class="home-section-title">Unidades de almacenamiento</h2>
                            <p class="home-section-sub">Haz clic en cualquier unidad para mapear sus carpetas, mapa visual (Treemap) y cambios de espacio.</p>
                        </div>
                        <button id="btn-home-pick-folder" class="btn">Elegir carpeta...</button>
                    </div>

                    <div class="home-drives-grid">
                        ${drivesCardsHtml || '<div class="hw-card"><div class="hw-card-meta">Detectando discos montados...</div></div>'}
                    </div>
                </section>

                <!-- Quick Actions Bento Grid -->
                <section class="home-section">
                    <div class="home-section-header">
                        <div>
                            <h2 class="home-section-title">Herramientas rápidas</h2>
                            <p class="home-section-sub">Todo lo necesario para liberar gigabytes, limpiar residuos y mantener Windows ágil.</p>
                        </div>
                    </div>

                    <div class="home-bento-grid">
                        <button class="home-bento-card" data-goto-tab="junk" data-goto-sub="caches">
                            <div class="home-bento-icon">${icons.sparkles}</div>
                            <div class="home-bento-body">
                                <div class="home-bento-title">Limpiador de Basura</div>
                                <div class="home-bento-desc">${escapeHtml(junkHint)}</div>
                            </div>
                        </button>

                        <button class="home-bento-card" data-goto-tab="junk" data-goto-sub="dev">
                            <div class="home-bento-icon">${icons.code}</div>
                            <div class="home-bento-body">
                                <div class="home-bento-title">Proyectos Dev y Sistema</div>
                                <div class="home-bento-desc">Limpia node_modules, .venv, target, WSL2 y revisa hiberfil.sys</div>
                            </div>
                        </button>

                        <button class="home-bento-card" data-goto-tab="duplicates">
                            <div class="home-bento-icon">${icons.copy}</div>
                            <div class="home-bento-body">
                                <div class="home-bento-title">Archivos Repetidos</div>
                                <div class="home-bento-desc">Detección exacta SHA-256 con vista previa de fotos y filtros</div>
                            </div>
                        </button>

                        <button class="home-bento-card" data-goto-tab="apps" data-goto-sub="installed">
                            <div class="home-bento-icon">${icons.grid}</div>
                            <div class="home-bento-body">
                                <div class="home-bento-title">Programas e Inicio</div>
                                <div class="home-bento-desc">Desinstalación silenciosa con limpieza de residuos y arranque</div>
                            </div>
                        </button>

                        <button class="home-bento-card" data-goto-tab="updates" data-goto-sub="software">
                            <div class="home-bento-icon">${icons.download}</div>
                            <div class="home-bento-body">
                                <div class="home-bento-title">Actualizaciones y Drivers</div>
                                <div class="home-bento-desc">${escapeHtml(swHint)}</div>
                            </div>
                        </button>

                        <button class="home-bento-card" data-goto-tab="hardware" data-goto-sub="ports">
                            <div class="home-bento-icon">${icons.cpu}</div>
                            <div class="home-bento-body">
                                <div class="home-bento-title">Procesos y Puertos</div>
                                <div class="home-bento-desc">Consumo CPU/RAM agrupado por app e inspector de puertos (:3000, :8080)</div>
                            </div>
                        </button>
                    </div>
                </section>

                <section class="wu-box" style="margin-top: 8px;">
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;">
                        <div>
                            <div class="wu-box-title">Limpieza rápida 1-Clic</div>
                            <div class="junk-cat-desc" style="white-space:normal;">
                                ${
                                    state.quickCleanPreview
                                        ? `Listo para liberar ~${formatBytes(state.quickCleanPreview.totalBytes)} (${formatBytes(state.quickCleanPreview.safeJunkBytes)} en temporales/cachés seguros + ${formatBytes(state.quickCleanPreview.driverBytes)} en DriverStore antiguo).`
                                        : 'Analiza y limpia en un solo paso temporales seguros, Papelera y drivers antiguos sin uso.'
                                }
                            </div>
                        </div>
                        <div style="display:flex; gap:8px; flex-shrink:0;">
                            <button id="btn-quick-clean-scan" class="btn" ${state.quickCleanScanning || state.quickCleanRunning ? 'disabled' : ''}>
                                ${state.quickCleanScanning ? 'Analizando...' : state.quickCleanPreview ? 'Re-analizar' : 'Analizar ahora'}
                            </button>
                            ${
                                state.quickCleanPreview && state.quickCleanPreview.totalBytes > 0
                                    ? `<button id="btn-quick-clean-run" class="btn btn-primary" ${state.quickCleanRunning ? 'disabled' : ''}>
                                        ${state.quickCleanRunning ? 'Limpiando...' : `Limpiar (${formatBytes(state.quickCleanPreview.totalBytes)})`}
                                       </button>`
                                    : ''
                            }
                        </div>
                    </div>
                    ${
                        state.quickCleanToast
                            ? `<div class="junk-toast" style="margin-top:6px;"><span>${escapeHtml(state.quickCleanToast)}</span></div>`
                            : ''
                    }
                </section>
            </div>
            ${renderDiagnosticsModal()}
        </main>
    `;
}

export function bindHomeEvents(switchTabFn) {
    document.querySelectorAll('[data-home-drive]').forEach((card) => {
        card.addEventListener('click', () => {
            const drivePath = card.dataset.homeDrive;
            state.activeTab = 'disks';
            beginScan(drivePath);
        });
    });

    const homePick = document.getElementById('btn-home-pick-folder');
    if (homePick) {
        homePick.addEventListener('click', async () => {
            await pickCustomFolder(true);
        });
    }

    document.querySelectorAll('[data-goto-tab]').forEach((el) => {
        el.addEventListener('click', () => {
            const tab = el.dataset.gotoTab;
            const sub = el.dataset.gotoSub || '';
            if (tab === 'junk' && sub) state.junkSubTab = sub;
            if (tab === 'apps' && sub) state.appsSubTab = sub;
            if (tab === 'updates' && sub) state.updatesSubTab = sub;
            if (tab === 'hardware' && sub) state.hwSubTab = sub;
            switchTabFn(tab);
        });
    });

    const openDiagBtns = [
        document.getElementById('btn-open-diag'),
        document.getElementById('btn-open-diag-bar'),
        ...document.querySelectorAll('[data-open-diag]'),
    ].filter(Boolean);
    openDiagBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            state.showDiagModal = true;
            if (!state.sysDiag) runSystemDiagnostics();
            else triggerRender();
        });
    });

    const closeDiag = () => {
        state.showDiagModal = false;
        triggerRender();
    };
    const close1 = document.getElementById('btn-close-diag-modal');
    const close2 = document.getElementById('btn-close-diag-modal-2');
    if (close1) close1.addEventListener('click', closeDiag);
    if (close2) close2.addEventListener('click', closeDiag);

    const diagBackdrop = document.getElementById('diag-modal-backdrop');
    if (diagBackdrop) {
        diagBackdrop.addEventListener('click', (e) => {
            if (e.target === diagBackdrop) closeDiag();
        });
    }

    const refreshDiag = document.getElementById('btn-refresh-diag');
    if (refreshDiag) refreshDiag.addEventListener('click', () => runSystemDiagnostics(false));

    const restartAdmin = document.getElementById('btn-restart-admin');
    if (restartAdmin) restartAdmin.addEventListener('click', handleRestartAdmin);

    document.querySelectorAll('.btn-install-dep').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            handleInstallDependency(btn.dataset.depId, btn.dataset.depName);
        });
    });

    const explorerCb = document.getElementById('cb-explorer-menu');
    if (explorerCb) {
        explorerCb.addEventListener('change', () => {
            handleToggleExplorerMenu(explorerCb.checked);
        });
    }

    const dismissSysToast = document.getElementById('btn-dismiss-sys-toast');
    if (dismissSysToast) {
        dismissSysToast.addEventListener('click', () => {
            state.sysToast = '';
            triggerRender();
        });
    }

    const selfUpdBtn = document.getElementById('btn-self-update');
    if (selfUpdBtn) selfUpdBtn.addEventListener('click', handleSelfUpdate);

    const checkSelfUpdBtn = document.getElementById('btn-check-self-update');
    if (checkSelfUpdBtn) {
        checkSelfUpdBtn.addEventListener('click', async () => {
            state.sysToast = 'Comprobando GitHub Releases...';
            triggerRender();
            const upd = await CheckAppUpdate().catch(() => null);
            if (upd) {
                state.appUpdate = upd;
                state.sysToast = upd.updateAvailable
                    ? `Nueva versión ${upd.latestVersion} disponible. Cierra este cuadro y pulsa "Actualizar Weight" en Inicio.`
                    : `Ya estás en la última versión (${upd.currentVersion}).`;
            } else {
                state.sysToast = 'No se pudo consultar GitHub en este momento.';
            }
            triggerRender();
        });
    }

    const qcScanBtn = document.getElementById('btn-quick-clean-scan');
    if (qcScanBtn) qcScanBtn.addEventListener('click', runQuickCleanScan);

    const qcRunBtn = document.getElementById('btn-quick-clean-run');
    if (qcRunBtn) qcRunBtn.addEventListener('click', executeQuickClean);

    document.querySelectorAll('#diag-modal-backdrop [data-url]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            OpenURL(btn.dataset.url).catch(() => {});
        });
    });
}
