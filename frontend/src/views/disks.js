import {
    GetDrives,
    SelectFolder,
    StartScan,
    CancelScan,
    GetFolderView,
    OpenInExplorer,
    OpenTerminalAt,
    TrashFiles,
    GetLargestFiles,
    GetOldLargeFiles,
    GetEmptyDirs,
    SearchGlobal,
    SaveReport,
    GetSavedSnapshots,
} from '../../wailsjs/go/main/App';
import { PAGE_SIZE, state, triggerRender } from '../state';
import {
    formatBytes,
    formatSignedBytes,
    formatNumber,
    formatDuration,
    escapeHtml,
    barLevelClass,
    csvCell,
    computeTreemapRects,
    icons,
} from '../utils';

export async function loadDrives() {
    try {
        const [drives, snaps] = await Promise.all([
            GetDrives(),
            GetSavedSnapshots().catch(() => ({})),
        ]);
        state.drives = drives || [];
        if (snaps) state.savedSnapshots = snaps;
    } catch (err) {
        console.error('Error cargando discos:', err);
        state.drives = [];
    }
    triggerRender();
}

export async function beginScan(path) {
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
    state.globalSearch = false;
    state.globalResults = null;
    state.diskMode = 'browse';
    state.topFiles = null;
    state.oldFiles = null;
    state.emptyDirs = null;
    state.contextMenu = null;
    state.diskToast = '';
    state.visibleLimit = PAGE_SIZE;
    triggerRender();

    try {
        await StartScan(path);
    } catch (err) {
        state.scanning = false;
        state.error = String(err);
        triggerRender();
    }
}

export async function navigateToFolder(path) {
    if (!path || state.scanning) return;
    try {
        const view = await GetFolderView(path);
        state.view = view;
        state.searchQuery = '';
        state.visibleLimit = PAGE_SIZE;
        triggerRender();
        const mainEl = document.querySelector('.main-content');
        if (mainEl) mainEl.scrollTop = 0;
    } catch (err) {
        console.error('Error navegando carpeta:', err);
    }
}

export async function pickCustomFolder(switchToDisks = false) {
    try {
        const folder = await SelectFolder();
        if (folder) {
            if (switchToDisks) state.activeTab = 'disks';
            beginScan(folder);
        }
    } catch (err) {
        console.error('Error eligiendo carpeta:', err);
    }
}

export function getFilteredItems() {
    if (!state.view || !state.view.items) return [];
    const q = state.searchQuery.trim().toLowerCase();
    return state.view.items.filter((item) => {
        if (state.onlyFolders && !item.isDir) return false;
        if (q && !item.name.toLowerCase().includes(q)) return false;
        return true;
    });
}

let globalSearchTimer = null;
function scheduleGlobalSearch() {
    if (globalSearchTimer) clearTimeout(globalSearchTimer);
    const q = state.searchQuery.trim();
    if (!q) {
        state.globalResults = null;
        triggerRender();
        return;
    }
    globalSearchTimer = setTimeout(async () => {
        try {
            state.globalResults = (await SearchGlobal(q, 200)) || [];
        } catch (err) {
            state.globalResults = [];
        }
        triggerRender();
    }, 140);
}

export function getActiveDiskItems() {
    const q = state.searchQuery.trim().toLowerCase();
    if (state.globalSearch && q) {
        return state.globalResults || [];
    }
    if (state.diskMode === 'top100') {
        return (state.topFiles || []).filter(
            (it) => !q || it.name.toLowerCase().includes(q) || it.path.toLowerCase().includes(q)
        );
    }
    if (state.diskMode === 'old') {
        return (state.oldFiles || []).filter(
            (it) => !q || it.name.toLowerCase().includes(q) || it.path.toLowerCase().includes(q)
        );
    }
    if (state.diskMode === 'empty') {
        return (state.emptyDirs || []).filter(
            (it) => !q || it.name.toLowerCase().includes(q) || it.path.toLowerCase().includes(q)
        );
    }
    return getFilteredItems();
}

export async function setDiskMode(mode) {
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
    triggerRender();
}

export async function exportDiskCSV() {
    const items = getActiveDiskItems();
    if (!items.length) return;
    const rows = ['Nombre,Tipo,Tamaño (Bytes),Tamaño,Ruta'];
    for (const it of items) {
        rows.push(
            [
                csvCell(it.name),
                it.isDir ? 'Carpeta' : 'Archivo',
                it.size,
                csvCell(formatBytes(it.size)),
                csvCell(it.path),
            ].join(',')
        );
    }
    const saved = await SaveReport('weight_discos.csv', rows.join('\r\n')).catch(() => '');
    if (saved) {
        state.diskToast = `Reporte exportado en ${saved}`;
        triggerRender();
    }
}

export async function trashSingleItem(path, name) {
    state.contextMenu = null;
    try {
        const res = await TrashFiles([path]);
        state.diskToast = `"${name}" enviado a la Papelera (${formatBytes(res.freedBytes)}).`;
        if (state.topFiles) state.topFiles = state.topFiles.filter((x) => x.path !== path);
        if (state.oldFiles) state.oldFiles = state.oldFiles.filter((x) => x.path !== path);
        if (state.emptyDirs) state.emptyDirs = state.emptyDirs.filter((x) => x.path !== path);
        // Refresh FolderView from updated in-memory Go tree so parent sizes & categories update immediately
        if (state.view && state.view.path) {
            const refreshed = await GetFolderView(state.view.path).catch(() => null);
            if (refreshed) state.view = refreshed;
        }
        await loadDrives();
    } catch (err) {
        state.diskToast = `Error moviendo a Papelera: ${err}`;
    }
    triggerRender();
}

export async function trashAllEmptyDirs() {
    if (!state.emptyDirs || !state.emptyDirs.length) return;
    const paths = state.emptyDirs.map((d) => d.path);
    try {
        const res = await TrashFiles(paths);
        state.diskToast = `${res.deletedItems} carpetas vacías enviadas a la Papelera.`;
        state.emptyDirs = [];
        if (state.view && state.view.path) {
            const refreshed = await GetFolderView(state.view.path).catch(() => null);
            if (refreshed) state.view = refreshed;
        }
    } catch (err) {
        state.diskToast = `Error limpiando carpetas vacías: ${err}`;
    }
    triggerRender();
}

export function renderNavBar() {
    if (state.activeTab !== 'disks' || !state.view) return '';
    const v = state.view;
    const crumbsHtml = (v.breadcrumbs || [])
        .map((c, idx, arr) => {
            const isLast = idx === arr.length - 1;
            const sep = idx > 0 ? '<span class="crumb-sep">/</span>' : '';
            return `${sep}<button class="crumb ${isLast ? 'current' : ''}" data-nav="${escapeHtml(c.path)}">${escapeHtml(c.name)}</button>`;
        })
        .join('');

    const rootDeltaBadge =
        v.prevScanAt && v.rootDeltaBytes
            ? `<span class="delta-pill ${v.rootDeltaBytes > 0 ? 'up' : 'down'}" title="Cambio total desde el escaneo anterior">${formatSignedBytes(v.rootDeltaBytes)}</span>`
            : '';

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
                ${rootDeltaBadge}
                <span class="nav-total" title="${formatNumber(v.dirCount)} carpetas · ${formatNumber(v.fileCount)} archivos · ${formatDuration(v.elapsedMs)}">
                    <strong>${formatBytes(v.totalSize)}</strong>
                </span>
                <input id="search-input" class="search-input" type="text" placeholder="${state.globalSearch ? 'Buscar en todo (*.mp4)...' : 'Filtrar...'}" value="${escapeHtml(state.searchQuery)}" />
                <button id="btn-toggle-global" class="filter-pill ${state.globalSearch ? 'active' : ''}" title="Buscar en todo el disco escaneado (acepta *.ext)">
                    Global
                </button>
                <button class="filter-pill ${state.diskMode === 'treemap' ? 'active' : ''}" data-disk-mode="treemap" title="Mapa visual proporcional de bloques (Treemap)">
                    Mapa visual
                </button>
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

function renderCategoryStrip(categories) {
    if (!categories || categories.length === 0) return '';
    const segmentsHtml = categories
        .filter((c) => c.percent >= 0.4)
        .map(
            (c) =>
                `<div class="cat-seg" style="width:${c.percent.toFixed(2)}%; background:${c.color};" title="${escapeHtml(c.name)}: ${formatBytes(c.size)} (${c.percent.toFixed(1)}%)"></div>`
        )
        .join('');

    const legendHtml = categories
        .slice(0, 6)
        .map(
            (c) => `
            <span class="cat-legend-item" title="${formatNumber(c.fileCount)} archivos">
                <span class="cat-dot" style="background:${c.color};"></span>
                <span>${escapeHtml(c.name)}</span>
                <strong>${formatBytes(c.size)}</strong>
            </span>
        `
        )
        .join('');

    return `
        <div class="cat-strip">
            <div class="cat-bar">${segmentsHtml}</div>
            <div class="cat-legend">${legendHtml}</div>
        </div>
    `;
}

function renderTreemapView(items) {
    const topItems = items.filter((it) => it.size > 0).slice(0, 32);
    if (topItems.length === 0) {
        return `<div class="empty-state"><h2>Sin bloques con tamaño para graficar</h2></div>`;
    }
    const rects = computeTreemapRects(topItems, 0, 0, 100, 100);
    const palette = [
        'rgba(59, 130, 246, 0.24)',
        'rgba(139, 92, 246, 0.22)',
        'rgba(16, 185, 129, 0.21)',
        'rgba(245, 158, 11, 0.21)',
        'rgba(6, 182, 212, 0.21)',
        'rgba(236, 72, 153, 0.20)',
    ];

    const blocksHtml = rects
        .map((r, idx) => {
            const it = r.item;
            const pct = (it.percentOfParent || 0).toFixed(1);
            const bg = it.isDir ? palette[idx % palette.length] : 'var(--bg-subtle)';
            const compact = r.w < 9 || r.h < 11;
            return `
                <div class="treemap-block ${it.isDir ? 'is-dir' : ''}"
                     style="left:${r.x.toFixed(2)}%; top:${r.y.toFixed(2)}%; width:${r.w.toFixed(2)}%; height:${r.h.toFixed(2)}%; background:${bg};"
                     data-treemap-path="${escapeHtml(it.path)}"
                     data-name="${escapeHtml(it.name)}"
                     data-isdir="${it.isDir ? '1' : '0'}"
                     title="${escapeHtml(it.name)} — ${formatBytes(it.size)} (${pct}%)">
                    ${
                        compact
                            ? ''
                            : `
                        <div class="treemap-label">${escapeHtml(it.name)}</div>
                        <div class="treemap-size">${formatBytes(it.size)} · ${pct}%</div>
                    `
                    }
                </div>
            `;
        })
        .join('');

    return `
        <div class="treemap-wrapper">
            <div class="treemap-hint">
                Haz clic en cualquier bloque de carpeta para entrar en él, o clic derecho para ver opciones.
            </div>
            <div class="treemap-canvas">
                ${blocksHtml}
            </div>
        </div>
    `;
}

export function renderDisksMain() {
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
                    <h2>${state.scanning ? 'Escaneando unidad...' : 'Elige un disco o una carpeta'}</h2>
                    <p>${
                        state.scanning
                            ? 'Calculando el peso de tus carpetas en paralelo.'
                            : 'Selecciona un disco en la barra superior o elige una carpeta personalizada.'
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

    const catStripHtml =
        state.diskMode === 'browse' || state.diskMode === 'treemap'
            ? renderCategoryStrip(state.view.categories)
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

    if (state.diskMode === 'treemap') {
        return `
            <main class="main-content" style="display:flex; flex-direction:column;">
                ${diskToastHtml}
                ${catStripHtml}
                ${renderTreemapView(filtered)}
                ${ctxMenuHtml}
            </main>
        `;
    }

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
                ${catStripHtml}
                <div class="empty-state" style="height:65%;">
                    <h2>Sin resultados</h2>
                    <p>${emptyMsg}</p>
                </div>
            </main>
        `;
    }

    const visibleItems = filtered.slice(0, state.visibleLimit);
    const hasMore = filtered.length > state.visibleLimit;
    const isSpecialMode = state.diskMode !== 'browse' || (state.globalSearch && state.searchQuery.trim().length > 0);

    const rowsHtml = visibleItems
        .map((item) => {
            const pct = Math.min(100, Math.max(0, item.percentOfParent || 0));
            const lvl = barLevelClass(pct);
            const titleMeta = item.isDir
                ? `${item.name} — ${formatNumber(item.fileCount)} archivos, ${formatNumber(item.dirCount)} carpetas`
                : item.path;
            const parentDir = isSpecialMode ? item.path.slice(0, item.path.lastIndexOf('\\')) : '';
            const modDate =
                state.diskMode === 'old' && item.modTime
                    ? ` · ${new Date(item.modTime * 1000).toISOString().slice(0, 10)}`
                    : '';
            const canDrill = item.isDir && state.diskMode === 'browse' && !state.globalSearch;
            const deltaHtml =
                item.hasDelta && Math.abs(item.deltaBytes) >= 1024 * 1024
                    ? `<span class="delta-pill ${item.deltaBytes > 0 ? 'up' : 'down'}" title="Cambio respecto al escaneo anterior">${formatSignedBytes(item.deltaBytes)}</span>`
                    : '';

            return `
                <tr class="item-row ${canDrill ? 'is-dir' : ''}" data-path="${escapeHtml(item.path)}" data-name="${escapeHtml(item.name)}" data-isdir="${item.isDir ? '1' : '0'}">
                    <td>
                        <div class="item-name-cell">
                            <span class="item-icon ${item.isDir ? 'dir' : 'file'}">${item.isDir ? icons.folder : icons.file}</span>
                            <div style="min-width:0; display:flex; flex-direction:column;">
                                <div style="display:flex; align-items:center; gap:8px; min-width:0;">
                                    <span class="item-name-text" title="${escapeHtml(titleMeta)}">${escapeHtml(item.name)}</span>
                                    ${deltaHtml}
                                </div>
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

    return `
        <main class="main-content">
            ${diskToastHtml}
            ${catStripHtml}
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

export function bindDisksEvents() {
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
            if (state.globalSearch || state.searchQuery.trim().startsWith('*.')) {
                if (!state.globalSearch && state.searchQuery.trim().startsWith('*.')) {
                    state.globalSearch = true;
                }
                scheduleGlobalSearch();
            } else {
                triggerRender();
            }
        });
    }

    const toggleGlobalBtn = document.getElementById('btn-toggle-global');
    if (toggleGlobalBtn) {
        toggleGlobalBtn.addEventListener('click', () => {
            state.globalSearch = !state.globalSearch;
            if (state.globalSearch && state.searchQuery.trim()) {
                scheduleGlobalSearch();
            } else {
                triggerRender();
            }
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
            triggerRender();
        });
    }

    const trashEmptyBtn = document.getElementById('btn-trash-empty-dirs');
    if (trashEmptyBtn) trashEmptyBtn.addEventListener('click', trashAllEmptyDirs);

    const openContext = (e, path, name, isDir) => {
        e.preventDefault();
        state.contextMenu = { x: e.clientX, y: e.clientY, path, name, isDir };
        triggerRender();
    };

    document.querySelectorAll('.item-row').forEach((row) => {
        row.addEventListener('contextmenu', (e) =>
            openContext(e, row.dataset.path, row.dataset.name || row.dataset.path, row.dataset.isdir === '1')
        );
    });

    document.querySelectorAll('.treemap-block').forEach((blk) => {
        blk.addEventListener('click', () => {
            if (blk.dataset.isdir === '1') {
                navigateToFolder(blk.dataset.treemapPath);
            }
        });
        blk.addEventListener('contextmenu', (e) =>
            openContext(e, blk.dataset.treemapPath, blk.dataset.name, blk.dataset.isdir === '1')
        );
    });

    document.querySelectorAll('[data-ctx-act]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const ctx = state.contextMenu;
            if (!ctx) return;
            const act = btn.dataset.ctxAct;
            state.contextMenu = null;
            if (act === 'explorer') {
                OpenInExplorer(ctx.path).catch(() => {});
                triggerRender();
            } else if (act === 'copy') {
                navigator.clipboard.writeText(ctx.path).then(() => {
                    state.diskToast = `Ruta copiada: ${ctx.path}`;
                    triggerRender();
                });
            } else if (act === 'terminal') {
                OpenTerminalAt(ctx.path).catch(() => {});
                triggerRender();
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
            triggerRender();
        });
    }

    document.querySelectorAll('.item-row.is-dir').forEach((row) => {
        row.addEventListener('click', (e) => {
            if (e.target.closest('.explorer-btn')) return;
            navigateToFolder(row.dataset.path);
        });
    });

    const loadMoreBtn = document.getElementById('btn-load-more');
    if (loadMoreBtn) {
        loadMoreBtn.addEventListener('click', () => {
            state.visibleLimit += PAGE_SIZE;
            triggerRender();
        });
    }
}
