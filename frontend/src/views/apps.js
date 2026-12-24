import {
    GetInstalledApps,
    GetIconsBatch,
    UninstallApp,
    FindLeftovers,
    TrashFiles,
    GetStartupItems,
    ToggleStartupItem,
    GetStoreApps,
    UninstallStoreApp,
    SaveReport,
} from '../../wailsjs/go/main/App';
import { state, triggerRender } from '../state';
import { formatBytes, escapeHtml, csvCell, icons } from '../utils';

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
        if (changed && state.activeTab === 'apps') triggerRender();
    } catch (err) {
        console.error('Error cargando iconos:', err);
    }
}

export async function runAppsCheck(silent = false) {
    if (!silent) {
        state.appsLoading = true;
        state.appsError = '';
        triggerRender();
    }
    try {
        state.appsResult = await GetInstalledApps();
        state.appsLoading = false;
        if (!silent || state.activeTab === 'apps' || state.activeTab === 'home') triggerRender();
        hydrateIconsForList(state.appsResult?.items, false);
    } catch (err) {
        state.appsError = String(err);
        state.appsLoading = false;
        if (!silent) triggerRender();
    }
}

export function getFilteredApps() {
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
        filtered.sort(
            (a, b) =>
                b.sizeBytes - a.sizeBytes ||
                a.name.toLowerCase().localeCompare(b.name.toLowerCase())
        );
    }
    return filtered;
}

export async function exportAppsCSV() {
    const items = getFilteredApps();
    if (!items.length) return;
    const rows = ['Programa,Fabricante,Versión,Tamaño,Fecha,Ubicación'];
    for (const a of items) {
        rows.push(
            [
                csvCell(a.name),
                csvCell(a.publisher),
                csvCell(a.version),
                csvCell(a.sizeBytes > 0 ? formatBytes(a.sizeBytes) : ''),
                csvCell(a.installDate),
                csvCell(a.installLocation),
            ].join(',')
        );
    }
    const saved = await SaveReport('weight_programas.csv', rows.join('\r\n')).catch(() => '');
    if (saved) {
        state.appsToast = `Lista exportada en ${saved}`;
        triggerRender();
    }
}

export async function executeUninstallApp() {
    const target = state.appConfirmTarget;
    if (!target || state.appsUninstallingId) return;
    state.appConfirmTarget = null;
    state.appsUninstallingId = target.id;
    state.appsToast = '';
    state.leftoversAppName = '';
    state.leftoversItems = [];
    triggerRender();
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
        triggerRender();
    }
}

export async function cleanLeftoversNow() {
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
    triggerRender();
}

export async function runStartupCheck(silent = false) {
    if (!silent) {
        state.startupLoading = true;
        state.startupError = '';
        triggerRender();
    }
    try {
        state.startupResult = await GetStartupItems();
        state.startupLoading = false;
        if (!silent || state.activeTab === 'apps') triggerRender();
        hydrateIconsForList(state.startupResult?.items, true);
    } catch (err) {
        state.startupError = String(err);
        state.startupLoading = false;
        if (!silent) triggerRender();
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
        triggerRender();
    }
}

export async function runStoreAppsCheck() {
    state.storeLoading = true;
    state.storeError = '';
    triggerRender();
    try {
        state.storeResult = await GetStoreApps();
    } catch (err) {
        state.storeError = String(err);
    } finally {
        state.storeLoading = false;
        triggerRender();
    }
}

async function handleUninstallStoreApp(pkgFullName, name) {
    if (!pkgFullName || state.storeRemovingPkg) return;
    state.storeRemovingPkg = pkgFullName;
    state.storeToast = '';
    triggerRender();
    try {
        const res = await UninstallStoreApp(pkgFullName, name);
        state.storeToast = res.message;
        if (res.success && state.storeResult && state.storeResult.items) {
            state.storeResult.items = state.storeResult.items.filter(
                (x) => x.packageFullName !== pkgFullName
            );
            state.storeResult.totalCount = state.storeResult.items.length;
        }
    } catch (err) {
        state.storeToast = `Error desinstalando ${name}: ${err}`;
    } finally {
        state.storeRemovingPkg = '';
        triggerRender();
    }
}

export function renderAppsMain() {
    const subTabsHtml = `
        <div class="subtabs-row">
            <div class="subtabs">
                <button class="filter-pill ${state.appsSubTab === 'installed' ? 'active' : ''}" data-apps-subtab="installed">Instalados</button>
                <button class="filter-pill ${state.appsSubTab === 'store' ? 'active' : ''}" data-apps-subtab="store">Microsoft Store</button>
                <button class="filter-pill ${state.appsSubTab === 'startup' ? 'active' : ''}" data-apps-subtab="startup">Inicio de Windows</button>
            </div>
        </div>
    `;

    if (state.appsSubTab === 'store') {
        if (state.storeLoading) {
            return `
                <main class="main-content">
                    <div class="junk-container">
                        ${subTabsHtml}
                        <div class="empty-state" style="height: 50vh;">
                            <div class="spinner" style="width: 22px; height: 22px;"></div>
                            <h2>Leyendo apps de Microsoft Store...</h2>
                            <p>Consultando paquetes AppX removibles de Windows.</p>
                        </div>
                    </div>
                </main>
            `;
        }
        if (state.storeError) {
            return `
                <main class="main-content">
                    <div class="junk-container">
                        ${subTabsHtml}
                        <div class="empty-state" style="height: 50vh;">
                            <h2>No se pudieron leer las apps de la Store</h2>
                            <p>${escapeHtml(state.storeError)}</p>
                            <button id="btn-retry-store" class="btn" style="margin-top: 8px;">Reintentar</button>
                        </div>
                    </div>
                </main>
            `;
        }
        const stRes = state.storeResult;
        const q = state.storeQuery.trim().toLowerCase();
        const stItems = (stRes?.items || []).filter(
            (a) =>
                !q ||
                a.name.toLowerCase().includes(q) ||
                (a.publisher && a.publisher.toLowerCase().includes(q))
        );
        const stToast = state.storeToast
            ? `<div class="junk-toast"><span>${escapeHtml(state.storeToast)}</span><button id="btn-dismiss-store-toast" class="btn btn-ghost">✕</button></div>`
            : '';

        const stRows =
            stItems.length === 0
                ? `<div class="empty-state" style="height: 35vh;"><h2>Sin resultados</h2></div>`
                : stItems
                      .map((a) => {
                          const isRem = state.storeRemovingPkg === a.packageFullName;
                          const initial = (a.name || '?').trim().charAt(0).toUpperCase();
                          return `
                              <div class="update-row">
                                  <div class="app-row-identity">
                                      <div class="app-icon-box"><span class="app-icon-fallback">${escapeHtml(initial)}</span></div>
                                      <div class="update-left">
                                          <span class="junk-cat-title">${escapeHtml(a.name)}</span>
                                          <span class="junk-cat-desc">${escapeHtml(a.publisher || 'Microsoft Store')} · v${escapeHtml(a.version || '—')}</span>
                                      </div>
                                  </div>
                                  <div class="update-right">
                                      <button class="btn btn-danger btn-remove-store-app" data-pkg="${escapeHtml(a.packageFullName)}" data-name="${escapeHtml(a.name)}" ${state.storeRemovingPkg ? 'disabled' : ''}>
                                          ${isRem ? 'Desinstalando...' : 'Desinstalar'}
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
                    ${stToast}
                    <div class="junk-header">
                        <div>
                            <div class="junk-total-label">Apps de Microsoft Store (UWP / AppX)</div>
                            <div class="junk-total-value">${stRes?.totalCount || 0} aplicaciones</div>
                            <div class="junk-total-sub">Incluye apps preinstaladas de Windows que se pueden desinstalar de forma segura.</div>
                        </div>
                        <div class="junk-actions">
                            <input id="store-search-input" class="search-input" type="text" placeholder="Buscar app..." value="${escapeHtml(state.storeQuery)}" />
                        </div>
                    </div>
                    <div class="junk-list">${stRows}</div>
                </div>
            </main>
        `;
    }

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
                      const meta = [a.publisher, a.version ? `v${a.version}` : '', a.installDate]
                          .filter(Boolean)
                          .join(' · ');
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

export function bindAppsEvents() {
    document.querySelectorAll('[data-apps-subtab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const next = btn.dataset.appsSubtab;
            if (next === state.appsSubTab) return;
            state.appsSubTab = next;
            if (next === 'startup' && !state.startupResult && !state.startupLoading) runStartupCheck();
            else if (next === 'store' && !state.storeResult && !state.storeLoading) runStoreAppsCheck();
            else if (next === 'installed' && !state.appsResult && !state.appsLoading) runAppsCheck();
            else triggerRender();
        });
    });

    const retryStoreBtn = document.getElementById('btn-retry-store');
    if (retryStoreBtn) retryStoreBtn.addEventListener('click', runStoreAppsCheck);

    const dismissStoreToast = document.getElementById('btn-dismiss-store-toast');
    if (dismissStoreToast) {
        dismissStoreToast.addEventListener('click', () => {
            state.storeToast = '';
            triggerRender();
        });
    }

    const storeSearch = document.getElementById('store-search-input');
    if (storeSearch) {
        storeSearch.addEventListener('input', (e) => {
            state.storeQuery = e.target.value;
            triggerRender();
        });
    }

    document.querySelectorAll('.btn-remove-store-app').forEach((btn) => {
        btn.addEventListener('click', () => handleUninstallStoreApp(btn.dataset.pkg, btn.dataset.name));
    });

    const retryStartupBtn = document.getElementById('btn-retry-startup');
    if (retryStartupBtn) retryStartupBtn.addEventListener('click', () => runStartupCheck());

    const dismissStartupToast = document.getElementById('btn-dismiss-startup-toast');
    if (dismissStartupToast) {
        dismissStartupToast.addEventListener('click', () => {
            state.startupToast = '';
            triggerRender();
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
            triggerRender();
        });
    }

    const retryAppsBtn = document.getElementById('btn-retry-apps');
    if (retryAppsBtn) retryAppsBtn.addEventListener('click', () => runAppsCheck());

    const dismissAppsToast = document.getElementById('btn-dismiss-apps-toast');
    if (dismissAppsToast) {
        dismissAppsToast.addEventListener('click', () => {
            state.appsToast = '';
            triggerRender();
        });
    }

    const appsSearchInput = document.getElementById('apps-search-input');
    if (appsSearchInput) {
        appsSearchInput.addEventListener('input', (e) => {
            state.appsQuery = e.target.value;
            triggerRender();
        });
    }

    document.querySelectorAll('[data-apps-sort]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.appsSort = btn.dataset.appsSort;
            triggerRender();
        });
    });

    const exportAppsBtn = document.getElementById('btn-export-apps');
    if (exportAppsBtn) exportAppsBtn.addEventListener('click', exportAppsCSV);

    document.querySelectorAll('.btn-uninstall-app').forEach((btn) => {
        btn.addEventListener('click', () => {
            const appObj = (state.appsResult?.items || []).find((x) => x.id === btn.dataset.appId);
            if (!appObj) return;
            state.appConfirmTarget = appObj;
            triggerRender();
        });
    });

    const cancelUninstall = document.getElementById('btn-cancel-uninstall');
    if (cancelUninstall) {
        cancelUninstall.addEventListener('click', () => {
            state.appConfirmTarget = null;
            triggerRender();
        });
    }

    const confirmUninstall = document.getElementById('btn-confirm-uninstall');
    if (confirmUninstall) confirmUninstall.addEventListener('click', executeUninstallApp);
}
