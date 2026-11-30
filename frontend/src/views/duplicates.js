import {
    FindDuplicates,
    TrashFiles,
    GetImagePreview,
    GetFolderView,
} from '../../wailsjs/go/main/App';
import { DUP_PAGE_SIZE, state, triggerRender } from '../state';
import { formatBytes, formatNumber, formatDuration, escapeHtml, icons } from '../utils';
import { loadDrives } from './disks';

export async function runDuplicatesScan() {
    if (!state.view || state.scanning) return;
    state.dupScanning = true;
    state.dupError = '';
    state.dupVisibleLimit = DUP_PAGE_SIZE;
    triggerRender();

    try {
        const res = await FindDuplicates(10 * 1024);
        state.dupResult = res;
        state.dupSelected = new Set();
        state.dupExpanded = new Set();
        if (res && res.groups && res.groups.length > 0) {
            res.groups.slice(0, 3).forEach((g) => {
                state.dupExpanded.add(g.id);
                if (g.isImage && g.files?.[0]?.path) {
                    ensureImagePreview(g.files[0].path);
                }
            });
        }
    } catch (err) {
        state.dupError = String(err);
    } finally {
        state.dupScanning = false;
        triggerRender();
    }
}

async function ensureImagePreview(path) {
    if (!path || state.dupPreviews[path]) return;
    state.dupPreviews[path] = '__loading__';
    try {
        const uri = await GetImagePreview(path);
        state.dupPreviews[path] = uri || '__none__';
        if (state.activeTab === 'duplicates') triggerRender();
    } catch (_) {
        state.dupPreviews[path] = '__none__';
    }
}

export function getFilteredDupGroups() {
    const groups = state.dupResult?.groups || [];
    if (state.dupCategory === 'all') return groups;
    return groups.filter((g) => g.category === state.dupCategory);
}

export function getSelectedDupStats() {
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

export function applyDupSmartRule(rule) {
    const groups = getFilteredDupGroups();
    if (!groups.length) return;
    state.dupSelected = new Set();

    for (const g of groups) {
        if (rule === 'keep_oldest') {
            // Index 0 is already sorted oldest first by backend
            for (let i = 1; i < g.files.length; i++) {
                state.dupSelected.add(g.files[i].path);
            }
        } else if (rule === 'keep_newest') {
            let newestIdx = 0;
            for (let i = 1; i < g.files.length; i++) {
                if ((g.files[i].modTime || 0) >= (g.files[newestIdx].modTime || 0)) {
                    newestIdx = i;
                }
            }
            g.files.forEach((f, idx) => {
                if (idx !== newestIdx) state.dupSelected.add(f.path);
            });
        } else if (rule === 'downloads_only') {
            const inDownloads = g.files.filter((f) => /\\downloads(\\|$)/i.test(f.dir || f.path));
            if (inDownloads.length > 0 && inDownloads.length < g.files.length) {
                // Keep all non-Downloads copies, trash only the ones inside Downloads
                inDownloads.forEach((f) => state.dupSelected.add(f.path));
            } else if (inDownloads.length === g.files.length) {
                // All copies are in Downloads -> keep oldest, select rest
                for (let i = 1; i < g.files.length; i++) {
                    state.dupSelected.add(g.files[i].path);
                }
            }
        }
    }
    triggerRender();
}

export async function executeDupTrash() {
    const stats = getSelectedDupStats();
    if (stats.count === 0) return;

    state.showDupConfirm = false;
    state.dupCleaning = true;
    state.dupLastClean = null;
    triggerRender();

    try {
        const res = await TrashFiles(stats.paths);
        state.dupLastClean = res;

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
        if (state.view && state.view.path) {
            const refreshed = await GetFolderView(state.view.path).catch(() => null);
            if (refreshed) state.view = refreshed;
        }
        await loadDrives();
    } catch (err) {
        state.dupError = String(err);
    } finally {
        state.dupCleaning = false;
        triggerRender();
    }
}

export function renderDuplicatesMain() {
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

    const catFilters = [
        { id: 'all', label: 'Todos' },
        { id: 'images', label: 'Imágenes' },
        { id: 'videos', label: 'Videos' },
        { id: 'docs', label: 'Documentos' },
        { id: 'archives', label: 'Comprimidos' },
        { id: 'code', label: 'Código' },
        { id: 'other', label: 'Otros' },
    ];

    const filterRowHtml = `
        <div class="subtabs-row">
            <div class="subtabs" style="flex-wrap:wrap;">
                ${catFilters
                    .map(
                        (c) =>
                            `<button class="filter-pill ${state.dupCategory === c.id ? 'active' : ''}" data-dup-cat="${c.id}">${c.label}</button>`
                    )
                    .join('')}
            </div>
            <div class="subtabs" style="flex-wrap:wrap;">
                <button class="btn btn-ghost" data-dup-rule="keep_oldest" title="Conserva el archivo más antiguo de cada grupo">Conservar antiguo</button>
                <button class="btn btn-ghost" data-dup-rule="keep_newest" title="Conserva la copia más reciente de cada grupo">Conservar reciente</button>
                <button class="btn btn-ghost" data-dup-rule="downloads_only" title="Selecciona solo duplicados ubicados en tu carpeta Descargas">Limpiar Descargas</button>
            </div>
        </div>
    `;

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

    const filteredGroups = getFilteredDupGroups();
    const visibleGroups = filteredGroups.slice(0, state.dupVisibleLimit);
    const hasMore = filteredGroups.length > state.dupVisibleLimit;

    const groupsHtml =
        visibleGroups.length === 0
            ? `<div class="empty-state" style="height:35vh;"><h2>Sin duplicados en esta categoría</h2><p>Cambia el filtro superior a "Todos".</p></div>`
            : visibleGroups
                  .map((g) => {
                      const expanded = state.dupExpanded.has(g.id);
                      const firstFile = g.files[0];
                      const firstName = firstFile?.name || 'Archivo';
                      const previewUri =
                          expanded && g.isImage && firstFile?.path
                              ? state.dupPreviews[firstFile.path]
                              : '';

                      const imgThumbHtml =
                          previewUri && previewUri.startsWith('data:image/')
                              ? `<div class="dup-preview-wrap"><img class="dup-preview-img" src="${previewUri}" alt="${escapeHtml(firstName)}" /></div>`
                              : '';

                      const filesHtml = expanded
                          ? `
                            <div class="junk-items-list">
                                ${imgThumbHtml}
                                ${g.files
                                    .map((f, idx) => {
                                        const checked = state.dupSelected.has(f.path);
                                        const isOrig = idx === 0;
                                        const dateStr = f.modTime
                                            ? new Date(f.modTime * 1000).toISOString().slice(0, 10)
                                            : '';
                                        return `
                                            <div class="junk-item-row">
                                                <label class="junk-item-left">
                                                    <input type="checkbox" class="junk-checkbox dup-file-cb" data-path="${escapeHtml(f.path)}" ${checked ? 'checked' : ''} />
                                                    <div class="junk-item-meta">
                                                        <div style="display:flex; align-items:center; gap:6px;">
                                                            <span class="junk-item-name" title="${escapeHtml(f.path)}">${escapeHtml(f.name)}</span>
                                                            ${isOrig ? '<span class="safety-tag">Más antiguo</span>' : ''}
                                                        </div>
                                                        <span class="junk-item-sub" title="${escapeHtml(f.dir)}">${escapeHtml(f.dir)}${dateStr ? ` · ${dateStr}` : ''}</span>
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
                                            ${g.isImage ? '<span class="safety-tag">Vista previa</span>' : ''}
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
                    Mostrar más (${formatNumber(filteredGroups.length - state.dupVisibleLimit)} grupos restantes)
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
                        <button id="btn-open-dup-modal" class="btn btn-primary" ${sel.count === 0 ? 'disabled' : ''}>
                            Enviar a Papelera (${formatBytes(sel.bytes)})
                        </button>
                    </div>
                </div>
                ${filterRowHtml}
                <div class="junk-list">
                    ${groupsHtml}
                </div>
                ${loadMoreHtml}
            </div>
            ${modalHtml}
        </main>
    `;
}

export function bindDuplicatesEvents() {
    const retryDupsBtn = document.getElementById('btn-retry-dups');
    if (retryDupsBtn) retryDupsBtn.addEventListener('click', runDuplicatesScan);

    const dismissDupToast = document.getElementById('btn-dismiss-dup-toast');
    if (dismissDupToast) {
        dismissDupToast.addEventListener('click', () => {
            state.dupLastClean = null;
            triggerRender();
        });
    }

    document.querySelectorAll('[data-dup-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.dupCategory = btn.dataset.dupCat;
            state.dupVisibleLimit = DUP_PAGE_SIZE;
            triggerRender();
        });
    });

    document.querySelectorAll('[data-dup-rule]').forEach((btn) => {
        btn.addEventListener('click', () => applyDupSmartRule(btn.dataset.dupRule));
    });

    const openDupModal = document.getElementById('btn-open-dup-modal');
    if (openDupModal) {
        openDupModal.addEventListener('click', () => {
            state.showDupConfirm = true;
            triggerRender();
        });
    }

    const cancelDupClean = document.getElementById('btn-cancel-dup-clean');
    if (cancelDupClean) {
        cancelDupClean.addEventListener('click', () => {
            state.showDupConfirm = false;
            triggerRender();
        });
    }

    const confirmDupClean = document.getElementById('btn-confirm-dup-clean');
    if (confirmDupClean) confirmDupClean.addEventListener('click', executeDupTrash);

    const loadMoreDups = document.getElementById('btn-load-more-dups');
    if (loadMoreDups) {
        loadMoreDups.addEventListener('click', () => {
            state.dupVisibleLimit += DUP_PAGE_SIZE;
            triggerRender();
        });
    }

    document.querySelectorAll('[data-toggle-dup]').forEach((hdr) => {
        hdr.addEventListener('click', () => {
            const id = hdr.dataset.toggleDup;
            if (state.dupExpanded.has(id)) {
                state.dupExpanded.delete(id);
            } else {
                state.dupExpanded.add(id);
                const g = (state.dupResult?.groups || []).find((x) => x.id === id);
                if (g && g.isImage && g.files?.[0]?.path) {
                    ensureImagePreview(g.files[0].path);
                }
            }
            triggerRender();
        });
    });

    document.querySelectorAll('.dup-file-cb').forEach((cb) => {
        cb.addEventListener('change', () => {
            const p = cb.dataset.path;
            if (cb.checked) state.dupSelected.add(p);
            else state.dupSelected.delete(p);
            triggerRender();
        });
    });
}
