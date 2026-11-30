import {
    CheckSoftware,
    UpgradeSoftware,
    UpgradeAllSoftware,
    CheckDrivers,
    CheckWindowsDriverUpdates,
    InstallDriversByIDs,
    InstallManufacturerUpdater,
    GetHardware,
    InstallDependency,
} from '../../wailsjs/go/main/App';
import { state, triggerRender } from '../state';
import { formatBytes, formatDuration, escapeHtml, icons } from '../utils';
import { runSystemDiagnostics } from './home';

export async function runSoftwareCheck() {
    state.swScanning = true;
    state.swError = '';
    triggerRender();
    try {
        const res = await CheckSoftware();
        state.swResult = res;
        if (res && res.error) state.swError = res.error;
    } catch (err) {
        state.swError = String(err);
    } finally {
        state.swScanning = false;
        triggerRender();
    }
}

export async function runUpgradeOne(id, name) {
    if (!id || state.swUpgradingId) return;
    state.swUpgradingId = id;
    state.swToast = '';
    triggerRender();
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
        triggerRender();
    }
}

export async function runUpgradeAll() {
    if (state.swUpgradingId) return;
    state.swUpgradingId = '__all__';
    state.swToast = '';
    triggerRender();
    try {
        const res = await UpgradeAllSoftware();
        state.swToast = res.message;
        await runSoftwareCheck();
    } catch (err) {
        state.swToast = `Error al actualizar: ${err}`;
    } finally {
        state.swUpgradingId = '';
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

async function hydrateOnlineDriverUpdates() {
    if (!state.drvResult || state.drvCheckingOnline) return;
    state.drvCheckingOnline = true;
    triggerRender();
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
                    const dManufFirst =
                        ((d.manufacturer || '').toLowerCase().split(/\s+/)[0]) || '';
                    for (let i = 0; i < updates.length; i++) {
                        if (matched.has(i)) continue;
                        const u = updates[i];
                        const uModel = (u.driverModel || '').trim().toLowerCase();
                        const uTitle = (u.title || '').toLowerCase();
                        const uClass = (u.driverClass || '').toLowerCase();
                        const modelMatch =
                            uModel && (dName.includes(uModel) || uModel.includes(dName));
                        const classMatch =
                            uClass &&
                            dClass &&
                            uClass.includes(dClass) &&
                            dManufFirst &&
                            uTitle.includes(dManufFirst);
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
        triggerRender();
    }
}

async function runInstallSpecificDrivers(updateIds, label) {
    state.drvToast = '';
    triggerRender();
    try {
        const res = await InstallDriversByIDs(updateIds || [], label || 'hardware');
        state.drvToast = res.message;
    } catch (err) {
        state.drvToast = `Error instalando driver: ${err}`;
    }
    triggerRender();
}

async function runInstallVendorTool(wingetId, toolName) {
    if (!wingetId || state.installingVendorId) return;
    state.installingVendorId = wingetId;
    state.drvToast = '';
    triggerRender();
    try {
        const res = await InstallManufacturerUpdater(wingetId);
        state.drvToast = `${toolName}: ${res.message}`;
    } catch (err) {
        state.drvToast = `Error instalando ${toolName}: ${err}`;
    } finally {
        state.installingVendorId = '';
        triggerRender();
    }
}

export function renderUpdatesMain() {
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
                                          const tagCls =
                                              d.status === 'obsolete'
                                                  ? 'obsolete'
                                                  : d.status === 'aging'
                                                    ? 'review'
                                                    : '';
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
                            pendingTotal > 0
                                ? `${pendingTotal} actualizaciones listas`
                                : 'Drivers firmados al día'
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
            triggerRender();
        });
    });

    document.querySelectorAll('.btn-install-vendor').forEach((btn) => {
        btn.addEventListener('click', () =>
            runInstallVendorTool(btn.dataset.vendorId, btn.dataset.vendorName)
        );
    });

    const installAllDrvBtn = document.getElementById('btn-install-all-drivers');
    if (installAllDrvBtn) {
        installAllDrvBtn.addEventListener('click', () =>
            runInstallSpecificDrivers([], 'todos los drivers pendientes')
        );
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
}
