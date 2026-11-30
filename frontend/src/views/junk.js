import {
    ScanJunk,
    CleanJunk,
    ScanDevProjects,
    SelectFolder,
    TrashFiles,
    GetSystemSpace,
    SetHibernation,
    OpenStorageSettings,
} from '../../wailsjs/go/main/App';
import { state, triggerRender } from '../state';
import { formatBytes, formatNumber, formatDuration, escapeHtml, icons } from '../utils';
import { loadDrives } from './disks';

export async function runJunkScan() {
    state.junkScanning = true;
    state.junkError = '';
    triggerRender();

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
        triggerRender();
    }
}

export function getSelectedJunkStats() {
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

export function selectSafeJunkOnly() {
    if (!state.junkResult || !state.junkResult.categories) return;
    state.junkSelected = new Set();
    for (const cat of state.junkResult.categories) {
        if (cat.safety === 'safe') {
            for (const item of cat.items) {
                state.junkSelected.add(item.id);
            }
        }
    }
    triggerRender();
}

export async function executeJunkClean() {
    const stats = getSelectedJunkStats();
    if (stats.count === 0) return;

    state.showCleanConfirm = false;
    state.junkCleaning = true;
    state.junkLastClean = null;
    triggerRender();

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
        triggerRender();
    }
}

// ---------------- Dev Projects Cleaner ----------------

export async function runDevProjectsScan(customRoot = state.devCustomRoot) {
    state.devScanning = true;
    state.devError = '';
    state.devCustomRoot = customRoot || '';
    triggerRender();

    try {
        const res = await ScanDevProjects(state.devCustomRoot);
        state.devResult = res;
        state.devSelected = new Set();
        // Auto-select inactive projects (+30 days) that are safe to trash
        for (const it of res?.items || []) {
            if (it.canTrash && it.inactiveDays >= 30) {
                state.devSelected.add(it.id);
            }
        }
    } catch (err) {
        state.devError = String(err);
    } finally {
        state.devScanning = false;
        triggerRender();
    }
}

export async function pickDevCustomFolder() {
    try {
        const dir = await SelectFolder();
        if (dir) {
            await runDevProjectsScan(dir);
        }
    } catch (_) {}
}

function getSelectedDevStats() {
    const items = state.devResult?.items || [];
    let count = 0;
    let bytes = 0;
    const paths = [];
    for (const it of items) {
        if (it.canTrash && state.devSelected.has(it.id)) {
            count++;
            bytes += it.size;
            paths.push(it.path);
        }
    }
    return { count, bytes, paths };
}

export async function executeDevTrash() {
    const stats = getSelectedDevStats();
    if (stats.count === 0) return;
    state.devCleaning = true;
    state.devToast = '';
    triggerRender();
    try {
        const res = await TrashFiles(stats.paths);
        state.devToast = `Se enviaron ${res.deletedItems} carpetas de dependencias (${formatBytes(res.freedBytes)}) a la Papelera.`;
        await loadDrives();
        await runDevProjectsScan(state.devCustomRoot);
    } catch (err) {
        state.devToast = `Error limpiando proyectos: ${err}`;
    } finally {
        state.devCleaning = false;
        triggerRender();
    }
}

// ---------------- System Hidden Space ----------------

export async function runSystemSpaceCheck() {
    state.sysSpaceLoading = true;
    state.sysSpaceError = '';
    triggerRender();
    try {
        state.sysSpaceResult = await GetSystemSpace();
    } catch (err) {
        state.sysSpaceError = String(err);
    } finally {
        state.sysSpaceLoading = false;
        triggerRender();
    }
}

export async function handleToggleHibernation(enable) {
    if (state.sysSpaceBusy) return;
    state.sysSpaceBusy = true;
    state.sysSpaceToast = '';
    triggerRender();
    try {
        const res = await SetHibernation(enable);
        state.sysSpaceToast = res.message;
        if (res.success) {
            await loadDrives();
            await runSystemSpaceCheck();
        }
    } catch (err) {
        state.sysSpaceToast = `Error: ${err}`;
    } finally {
        state.sysSpaceBusy = false;
        triggerRender();
    }
}

export function renderJunkMain() {
    const subTabsHtml = `
        <div class="subtabs-row">
            <div class="subtabs">
                <button class="filter-pill ${state.junkSubTab === 'caches' ? 'active' : ''}" data-junk-subtab="caches">Temporales y Cachés</button>
                <button class="filter-pill ${state.junkSubTab === 'dev' ? 'active' : ''}" data-junk-subtab="dev">Proyectos Dev (node_modules)</button>
                <button class="filter-pill ${state.junkSubTab === 'system' ? 'active' : ''}" data-junk-subtab="system">Sistema Windows (hiberfil / pagefile)</button>
            </div>
        </div>
    `;

    // ---- SUBTAB 2: DEV PROJECTS CLEANER ----
    if (state.junkSubTab === 'dev') {
        if (state.devScanning || state.devCleaning) {
            return `
                <main class="main-content">
                    <div class="junk-container">
                        ${subTabsHtml}
                        <div class="empty-state" style="height:50vh;">
                            <div class="spinner" style="width:22px; height:22px;"></div>
                            <h2>${state.devCleaning ? 'Enviando carpetas a la Papelera...' : 'Buscando dependencias pesadas de desarrollo...'}</h2>
                            <p>Analizando node_modules, .venv, target (Rust), .next, obj (.NET) y discos virtuales WSL2/Docker.</p>
                        </div>
                    </div>
                </main>
            `;
        }

        const res = state.devResult;
        const items = res?.items || [];
        const sel = getSelectedDevStats();
        const devToastHtml = state.devToast
            ? `<div class="junk-toast"><span>${escapeHtml(state.devToast)}</span><button id="btn-dismiss-dev-toast" class="btn btn-ghost">✕</button></div>`
            : '';

        const rootsText = state.devCustomRoot
            ? `Carpeta: ${state.devCustomRoot}`
            : `Carpetas de usuario (${(res?.scannedRoots || []).length} ubicaciones + WSL2/Docker)`;

        const rowsHtml =
            items.length === 0
                ? `
                    <div class="empty-state" style="height:38vh;">
                        <h2>Sin dependencias pesadas detectadas</h2>
                        <p>No encontramos carpetas node_modules, .venv o target mayores a 2 MB en las rutas revisadas. Puedes elegir otra carpeta de código arriba.</p>
                    </div>
                `
                : items
                      .map((it) => {
                          const checked = state.devSelected.has(it.id);
                          const staleTag =
                              it.inactiveDays >= 30
                                  ? `<span class="safety-tag review">Inactivo ${it.inactiveDays}d</span>`
                                  : it.inactiveDays > 0
                                    ? `<span class="safety-tag">Hace ${it.inactiveDays}d</span>`
                                    : '';

                          return `
                            <div class="update-row">
                                <label class="junk-item-left" style="cursor:${it.canTrash ? 'pointer' : 'default'};">
                                    ${
                                        it.canTrash
                                            ? `<input type="checkbox" class="junk-checkbox dev-item-cb" data-dev-id="${escapeHtml(it.id)}" ${checked ? 'checked' : ''} />`
                                            : `<span class="safety-tag">Disco Virtual</span>`
                                    }
                                    <div class="junk-item-meta">
                                        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                                            <span class="junk-cat-title">${escapeHtml(it.projectName)}</span>
                                            <span class="safety-tag">${escapeHtml(it.artifactType)}</span>
                                            <span class="safety-tag">${escapeHtml(it.ecosystem)}</span>
                                            ${staleTag}
                                        </div>
                                        <span class="junk-item-sub" title="${escapeHtml(it.path)}">${escapeHtml(it.path)}</span>
                                    </div>
                                </label>
                                <div class="junk-item-right">
                                    <span class="junk-item-size">${formatBytes(it.size)}</span>
                                    <button class="explorer-btn" style="opacity:0.75;" data-open="${escapeHtml(it.path)}" title="Abrir en el Explorador">
                                        ${icons.external}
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
                    ${devToastHtml}
                    <div class="junk-header">
                        <div>
                            <div class="junk-total-label">Limpiador de Proyectos Dev · ${escapeHtml(rootsText)}</div>
                            <div class="junk-total-value">${formatBytes(res?.totalSize || 0)}</div>
                            <div class="junk-total-sub">${items.length} carpetas detectadas · Se regeneran fácilmente con npm install / pip / cargo · ${formatDuration(res?.elapsedMs || 0)}</div>
                        </div>
                        <div class="junk-actions">
                            ${
                                state.devCustomRoot
                                    ? `<button id="btn-dev-reset-root" class="btn btn-ghost">Rutas por defecto</button>`
                                    : ''
                            }
                            <button id="btn-dev-pick-folder" class="btn">Elegir carpeta de proyectos...</button>
                            <button id="btn-dev-clean" class="btn btn-primary" ${sel.count === 0 ? 'disabled' : ''}>
                                Enviar a Papelera (${formatBytes(sel.bytes)})
                            </button>
                        </div>
                    </div>
                    <div class="junk-list">${rowsHtml}</div>
                </div>
            </main>
        `;
    }

    // ---- SUBTAB 3: HIDDEN WINDOWS SYSTEM SPACE ----
    if (state.junkSubTab === 'system') {
        if (state.sysSpaceLoading) {
            return `
                <main class="main-content">
                    <div class="junk-container">
                        ${subTabsHtml}
                        <div class="empty-state" style="height:50vh;">
                            <div class="spinner" style="width:22px; height:22px;"></div>
                            <h2>Inspeccionando archivos reservados de Windows...</h2>
                        </div>
                    </div>
                </main>
            `;
        }

        const sRes = state.sysSpaceResult;
        const sItems = sRes?.items || [];
        const sToastHtml = state.sysSpaceToast
            ? `<div class="junk-toast"><span>${escapeHtml(state.sysSpaceToast)}</span><button id="btn-dismiss-sysspace-toast" class="btn btn-ghost">✕</button></div>`
            : '';

        const cardsHtml = sItems
            .map((it) => {
                let actionBtn = '';
                if (it.actionId === 'disable_hibernation') {
                    actionBtn = `<button id="btn-disable-hiber" class="btn btn-primary" ${state.sysSpaceBusy ? 'disabled' : ''}>${escapeHtml(it.actionLabel)}</button>`;
                } else if (it.actionId === 'open_storage_settings') {
                    actionBtn = `<button id="btn-open-storage-sense" class="btn">${escapeHtml(it.actionLabel)}</button>`;
                }
                return `
                    <div class="hw-card full">
                        <div class="hw-card-top">
                            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                                <span class="junk-cat-title">${escapeHtml(it.name)}</span>
                                <span class="safety-tag">${escapeHtml(it.safetyNote)}</span>
                            </div>
                            <span class="junk-cat-size" style="font-size:15px; font-weight:600;">${formatBytes(it.size)}</span>
                        </div>
                        <div class="hw-card-meta" style="line-height:1.5;">${escapeHtml(it.description)}</div>
                        <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:4px; flex-wrap:wrap;">
                            <span class="top-file-path">${escapeHtml(it.path)}</span>
                            ${actionBtn}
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
                            <div class="junk-total-label">Espacio reservado por el sistema operativo</div>
                            <div class="junk-total-value">${formatBytes(sRes?.totalBytes || 0)}</div>
                            <div class="junk-total-sub">Archivos bloqueados del sistema que suelen pasar desapercibidos en el Explorador de Windows.</div>
                        </div>
                        ${
                            sRes && !sRes.hibernationEnabled
                                ? `<div class="junk-actions"><button id="btn-enable-hiber" class="btn btn-ghost" ${state.sysSpaceBusy ? 'disabled' : ''}>Reactivar hibernación</button></div>`
                                : ''
                        }
                    </div>
                    <div class="hw-grid">
                        ${cardsHtml || '<div class="empty-state"><h2>Sin archivos ocultos significativos</h2></div>'}
                    </div>
                </div>
            </main>
        `;
    }

    // ---- SUBTAB 1: STANDARD JUNK & CACHES ----
    if (state.junkScanning || state.junkCleaning) {
        return `
            <main class="main-content">
                <div class="junk-container">
                    ${subTabsHtml}
                    <div class="empty-state" style="height:50vh;">
                        <div class="spinner" style="width: 22px; height: 22px;"></div>
                        <h2>${state.junkCleaning ? 'Limpiando...' : 'Analizando archivos basura...'}</h2>
                        <p>${state.junkCleaning ? 'Liberando espacio de forma segura.' : 'Revisando temporales, cachés y Papelera.'}</p>
                    </div>
                </div>
            </main>
        `;
    }

    if (state.junkError) {
        return `
            <main class="main-content">
                <div class="junk-container">
                    ${subTabsHtml}
                    <div class="empty-state" style="height:50vh;">
                        <h2>No se pudo analizar</h2>
                        <p>${escapeHtml(state.junkError)}</p>
                        <button id="btn-retry-junk" class="btn" style="margin-top: 8px;">Reintentar</button>
                    </div>
                </div>
            </main>
        `;
    }

    const res = state.junkResult;
    if (!res || !res.categories || res.categories.length === 0) {
        return `
            <main class="main-content">
                <div class="junk-container">
                    ${subTabsHtml}
                    <div class="empty-state" style="height:50vh;">
                        <h2>Todo limpio</h2>
                        <p>No se encontraron archivos temporales ni cachés significativos.</p>
                    </div>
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
                ${subTabsHtml}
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

export function bindJunkEvents() {
    document.querySelectorAll('[data-junk-subtab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const next = btn.dataset.junkSubtab;
            if (next === state.junkSubTab) return;
            state.junkSubTab = next;
            if (next === 'caches' && !state.junkResult && !state.junkScanning) runJunkScan();
            else if (next === 'dev' && !state.devResult && !state.devScanning) runDevProjectsScan();
            else if (next === 'system' && !state.sysSpaceResult && !state.sysSpaceLoading) runSystemSpaceCheck();
            else triggerRender();
        });
    });

    const retryJunkBtn = document.getElementById('btn-retry-junk');
    if (retryJunkBtn) retryJunkBtn.addEventListener('click', runJunkScan);

    const dismissToast = document.getElementById('btn-dismiss-toast');
    if (dismissToast) {
        dismissToast.addEventListener('click', () => {
            state.junkLastClean = null;
            triggerRender();
        });
    }

    const selectSafeBtn = document.getElementById('btn-select-safe');
    if (selectSafeBtn) selectSafeBtn.addEventListener('click', selectSafeJunkOnly);

    const openModalBtn = document.getElementById('btn-open-clean-modal');
    if (openModalBtn) {
        openModalBtn.addEventListener('click', () => {
            state.showCleanConfirm = true;
            triggerRender();
        });
    }

    const cancelCleanBtn = document.getElementById('btn-cancel-clean');
    if (cancelCleanBtn) {
        cancelCleanBtn.addEventListener('click', () => {
            state.showCleanConfirm = false;
            triggerRender();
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
            triggerRender();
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
            triggerRender();
        });
    });

    document.querySelectorAll('.junk-item-cb').forEach((cb) => {
        cb.addEventListener('change', () => {
            const id = cb.dataset.id;
            if (cb.checked) state.junkSelected.add(id);
            else state.junkSelected.delete(id);
            triggerRender();
        });
    });

    // Dev cleaner events
    const devPickBtn = document.getElementById('btn-dev-pick-folder');
    if (devPickBtn) devPickBtn.addEventListener('click', pickDevCustomFolder);

    const devResetBtn = document.getElementById('btn-dev-reset-root');
    if (devResetBtn) devResetBtn.addEventListener('click', () => runDevProjectsScan(''));

    const devCleanBtn = document.getElementById('btn-dev-clean');
    if (devCleanBtn) devCleanBtn.addEventListener('click', executeDevTrash);

    const dismissDevToast = document.getElementById('btn-dismiss-dev-toast');
    if (dismissDevToast) {
        dismissDevToast.addEventListener('click', () => {
            state.devToast = '';
            triggerRender();
        });
    }

    document.querySelectorAll('.dev-item-cb').forEach((cb) => {
        cb.addEventListener('change', () => {
            const id = cb.dataset.devId;
            if (cb.checked) state.devSelected.add(id);
            else state.devSelected.delete(id);
            triggerRender();
        });
    });

    // System space events
    const disableHiber = document.getElementById('btn-disable-hiber');
    if (disableHiber) disableHiber.addEventListener('click', () => handleToggleHibernation(false));

    const enableHiber = document.getElementById('btn-enable-hiber');
    if (enableHiber) enableHiber.addEventListener('click', () => handleToggleHibernation(true));

    const openStorageSense = document.getElementById('btn-open-storage-sense');
    if (openStorageSense) openStorageSense.addEventListener('click', () => OpenStorageSettings().catch(() => {}));

    const dismissSysSpaceToast = document.getElementById('btn-dismiss-sysspace-toast');
    if (dismissSysSpaceToast) {
        dismissSysSpaceToast.addEventListener('click', () => {
            state.sysSpaceToast = '';
            triggerRender();
        });
    }
}
