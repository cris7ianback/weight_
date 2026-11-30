import {
    GetHardware,
    GetProcesses,
    KillProcess,
    KillProcessGroup,
    GetListeningPorts,
    SaveReport,
    OpenInExplorer,
} from '../../wailsjs/go/main/App';
import { state, triggerRender } from '../state';
import { formatBytes, formatNumber, formatDuration, escapeHtml, barLevelClass, icons } from '../utils';

let procTimer = null;

export function syncProcTimer() {
    if (procTimer) {
        clearInterval(procTimer);
        procTimer = null;
    }
    if (state.activeTab === 'hardware' && state.hwSubTab === 'processes' && state.procAutoRefresh) {
        procTimer = setInterval(() => {
            if (!state.procLoading) runProcessesCheck(true);
        }, 2500);
    }
}

export async function runHardwareCheck() {
    state.hwLoading = true;
    state.hwError = '';
    state.hwCopied = false;
    triggerRender();
    try {
        state.hwResult = await GetHardware();
    } catch (err) {
        state.hwError = String(err);
    } finally {
        state.hwLoading = false;
        triggerRender();
    }
}

export async function runProcessesCheck(silent = false) {
    if (!silent) {
        state.procLoading = true;
        state.procError = '';
        triggerRender();
    }
    try {
        state.procResult = await GetProcesses();
    } catch (err) {
        state.procError = String(err);
    } finally {
        state.procLoading = false;
        if (!silent || state.activeTab === 'hardware' || state.activeTab === 'home') {
            triggerRender();
        }
    }
}

export async function runPortsCheck() {
    state.portsLoading = true;
    state.portsError = '';
    triggerRender();
    try {
        state.portsResult = await GetListeningPorts();
    } catch (err) {
        state.portsError = String(err);
    } finally {
        state.portsLoading = false;
        triggerRender();
    }
}

async function handleKillProcess(pid, name, refreshPorts = false) {
    if (refreshPorts) state.portsToast = '';
    else state.procToast = '';
    try {
        const res = await KillProcess(pid);
        if (refreshPorts) {
            state.portsToast = `${name} (PID ${pid}): ${res.message}`;
            if (res.success) await runPortsCheck();
        } else {
            state.procToast = `${name}: ${res.message}`;
            if (res.success) await runProcessesCheck(true);
        }
    } catch (err) {
        if (refreshPorts) state.portsToast = `Error cerrando ${name}: ${err}`;
        else state.procToast = `Error cerrando ${name}: ${err}`;
    }
    triggerRender();
}

async function handleKillGroup(appName) {
    state.procToast = '';
    try {
        const res = await KillProcessGroup(appName);
        state.procToast = res.message;
        if (res.success) await runProcessesCheck(true);
    } catch (err) {
        state.procToast = `Error finalizando ${appName}: ${err}`;
    }
    triggerRender();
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
        triggerRender();
        setTimeout(() => {
            state.hwCopied = false;
            triggerRender();
        }, 2000);
    });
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
        h.battery?.present
            ? `Batería: ${h.battery.chargePercent}% (${h.battery.status})${h.battery.healthPercent > 0 ? ` · Salud ${h.battery.healthPercent}%` : ''}`
            : '',
        ``,
        `CPU: ${h.cpu?.name}`,
        `Núcleos/Hilos: ${h.cpu?.cores} / ${h.cpu?.threads} · Socket ${h.cpu?.socket || '—'}`,
        ``,
        `RAM Total: ${formatBytes(h.totalRam)} (${formatBytes(h.usedRam)} usados / ${formatBytes(h.freeRam)} libres)`,
        ...(h.ramSticks || []).map(
            (r, i) =>
                `  - Módulo ${i + 1}: ${formatBytes(r.capacity)} ${r.memType || ''} ${r.speedMHz || ''} MHz (${r.manufacturer || ''})`
        ),
        ``,
        `GPU:`,
        ...(h.gpus || []).map(
            (g) =>
                `  - ${g.name} | VRAM: ${formatBytes(g.adapterRam)} | Driver: ${g.driverVersion} (${g.driverDate})${g.tempC > 0 ? ` | ${g.tempC}°C` : ''}`
        ),
        ``,
        `Placa madre: ${h.motherboard?.manufacturer} ${h.motherboard?.product} | BIOS: ${h.motherboard?.biosVersion} (${h.motherboard?.biosDate})`,
        ``,
        `Almacenamiento:`,
        ...(h.disks || []).map(
            (d) =>
                `  - ${d.model} | ${formatBytes(d.size)} | ${d.interfaceType} ${d.mediaType} | Salud: ${d.healthStatus || '—'}${d.tempC > 0 ? ` | ${d.tempC}°C` : ''}`
        ),
        ``,
        `Red:`,
        ...(h.network || []).map(
            (n) => `  - ${n.name} (${n.status}) | IP: ${n.ipv4 || '—'} | MAC: ${n.macAddress || '—'}`
        ),
    ].filter((l) => l !== undefined);

    const saved = await SaveReport('weight_hardware.txt', lines.join('\r\n')).catch(() => '');
    if (saved) {
        state.hwCopied = true;
        triggerRender();
        setTimeout(() => {
            state.hwCopied = false;
            triggerRender();
        }, 2000);
    }
}

export function renderHardwareMain() {
    const hwSubTabsHtml = `
        <div class="subtabs-row">
            <div class="subtabs">
                <button class="filter-pill ${state.hwSubTab === 'specs' ? 'active' : ''}" data-hw-subtab="specs">Especificaciones</button>
                <button class="filter-pill ${state.hwSubTab === 'processes' ? 'active' : ''}" data-hw-subtab="processes">Procesos en vivo</button>
                <button class="filter-pill ${state.hwSubTab === 'ports' ? 'active' : ''}" data-hw-subtab="ports">Puertos locales</button>
            </div>
            ${
                state.hwSubTab === 'processes'
                    ? `
                        <div class="subtabs" style="flex-wrap:wrap;">
                            <input id="proc-search-input" class="search-input" type="text" placeholder="Filtrar proceso..." value="${escapeHtml(state.procQuery)}" />
                            <button class="filter-pill ${state.procGroupMode === 'grouped' ? 'active' : ''}" data-proc-group="grouped">Por aplicación</button>
                            <button class="filter-pill ${state.procGroupMode === 'flat' ? 'active' : ''}" data-proc-group="flat">Individuales</button>
                            <button class="filter-pill ${state.procSortBy === 'ram' ? 'active' : ''}" data-proc-sort="ram">RAM</button>
                            <button class="filter-pill ${state.procSortBy === 'cpu' ? 'active' : ''}" data-proc-sort="cpu">CPU %</button>
                            <button id="btn-toggle-proc-auto" class="filter-pill ${state.procAutoRefresh ? 'active' : ''}">En vivo (2.5s)</button>
                        </div>
                    `
                    : state.hwSubTab === 'ports'
                      ? `
                        <div class="subtabs">
                            <input id="ports-search-input" class="search-input" type="text" placeholder="Puerto o app (:3000, node)..." value="${escapeHtml(state.portsQuery)}" />
                            <button id="btn-toggle-ports-dev" class="filter-pill ${state.portsDevOnly ? 'active' : ''}">Solo puertos Dev (1024–9999)</button>
                        </div>
                    `
                      : ''
            }
        </div>
    `;

    // ---- LOCAL LISTENING PORTS INSPECTOR ----
    if (state.hwSubTab === 'ports') {
        if (state.portsLoading && !state.portsResult) {
            return `
                <main class="main-content">
                    <div class="junk-container">
                        ${hwSubTabsHtml}
                        <div class="empty-state" style="height: 50vh;">
                            <div class="spinner" style="width: 22px; height: 22px;"></div>
                            <h2>Inspeccionando puertos TCP en escucha...</h2>
                        </div>
                    </div>
                </main>
            `;
        }

        const pRes = state.portsResult;
        const q = state.portsQuery.trim().toLowerCase().replace(/^:/, '');
        const filteredPorts = (pRes?.items || []).filter((it) => {
            if (state.portsDevOnly && (it.port < 1024 || it.port > 9999)) return false;
            if (!q) return true;
            return (
                String(it.port).includes(q) ||
                it.processName.toLowerCase().includes(q) ||
                it.localAddress.toLowerCase().includes(q)
            );
        });

        const portsToastHtml = state.portsToast
            ? `<div class="junk-toast"><span>${escapeHtml(state.portsToast)}</span><button id="btn-dismiss-ports-toast" class="btn btn-ghost">✕</button></div>`
            : '';

        const portRowsHtml =
            filteredPorts.length === 0
                ? `<div class="empty-state" style="height: 36vh;"><h2>Sin puertos coincidentes</h2><p>Prueba desactivar el filtro Dev o limpiar la búsqueda.</p></div>`
                : filteredPorts
                      .map(
                          (it) => `
                        <div class="update-row">
                            <div class="update-left">
                                <div class="junk-cat-title-row">
                                    <span class="port-badge">:${it.port}</span>
                                    <span class="junk-cat-title">${escapeHtml(it.processName)}</span>
                                    <span class="safety-tag">${escapeHtml(it.protocol)}</span>
                                    <span class="safety-tag">PID ${it.pid}</span>
                                </div>
                                <span class="junk-cat-desc" title="${escapeHtml(it.processPath || '')}">
                                    Escuchando en ${escapeHtml(it.localAddress)}:${it.port}${it.processPath ? ` · ${escapeHtml(it.processPath)}` : ''}
                                </span>
                            </div>
                            <div class="update-right">
                                ${
                                    it.processPath
                                        ? `<button class="explorer-btn" style="opacity:0.7;" data-open="${escapeHtml(it.processPath)}" title="Ver ejecutable">${icons.external}</button>`
                                        : ''
                                }
                                ${
                                    it.pid > 4
                                        ? `<button class="btn btn-danger btn-kill-port-proc" data-pid="${it.pid}" data-proc-name="${escapeHtml(it.processName)}">Liberar puerto</button>`
                                        : ''
                                }
                            </div>
                        </div>
                    `
                      )
                      .join('');

        return `
            <main class="main-content">
                <div class="junk-container">
                    ${hwSubTabsHtml}
                    ${portsToastHtml}
                    <div class="junk-header">
                        <div>
                            <div class="junk-total-label">Inspector de Puertos Locales</div>
                            <div class="junk-total-value">${filteredPorts.length} puertos activos</div>
                            <div class="junk-total-sub">Total en el sistema: ${pRes?.totalPorts || 0} en escucha · ${formatDuration(pRes?.elapsedMs || 0)}</div>
                        </div>
                    </div>
                    <div class="junk-list">${portRowsHtml}</div>
                </div>
            </main>
        `;
    }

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
        const ramPct =
            pr && pr.totalRamBytes > 0 ? Math.round((pr.usedRamBytes / pr.totalRamBytes) * 100) : 0;
        const q = state.procQuery.trim().toLowerCase();
        const pToast = state.procToast
            ? `<div class="junk-toast"><span>${escapeHtml(state.procToast)}</span><button id="btn-dismiss-proc-toast" class="btn btn-ghost">✕</button></div>`
            : '';

        const sortComparator = (a, b) => {
            if (state.procSortBy === 'cpu') {
                return (b.cpuPercent || 0) - (a.cpuPercent || 0) || b.memoryBytes - a.memoryBytes;
            }
            return b.memoryBytes - a.memoryBytes;
        };

        let listHtml = '';
        if (state.procGroupMode === 'grouped' && pr?.groups) {
            const groups = pr.groups
                .filter((g) => !q || g.name.toLowerCase().includes(q))
                .slice()
                .sort(sortComparator);

            listHtml = groups
                .map((g) => {
                    const key = g.name.toLowerCase();
                    const expanded = state.procExpandedGroups.has(key);
                    const cpuLabel =
                        g.cpuPercent > 0 ? `CPU ${g.cpuPercent.toFixed(1)}%` : `CPU ${g.cpuSeconds}s`;

                    const subRows =
                        expanded && g.instanceCount > 1
                            ? `
                                <div class="junk-items-list">
                                    ${(g.processes || [])
                                        .map(
                                            (p) => `
                                            <div class="junk-item-row">
                                                <div class="junk-item-meta">
                                                    <span class="junk-item-name">PID ${p.pid} · ${escapeHtml(p.name)}</span>
                                                    <span class="junk-item-sub">${p.cpuPercent > 0 ? `CPU ${p.cpuPercent.toFixed(1)}%` : `${p.cpuSeconds}s acumulados`}</span>
                                                </div>
                                                <div class="junk-item-right">
                                                    <span class="junk-item-size">${formatBytes(p.memoryBytes)}</span>
                                                    <button class="btn btn-ghost btn-kill-proc" data-pid="${p.pid}" data-proc-name="${escapeHtml(p.name)}">Cerrar PID</button>
                                                </div>
                                            </div>
                                        `
                                        )
                                        .join('')}
                                </div>
                            `
                            : '';

                    return `
                        <section class="junk-category ${expanded ? 'expanded' : ''}">
                            <div class="update-row" data-toggle-proc-grp="${escapeHtml(key)}" style="cursor:${g.instanceCount > 1 ? 'pointer' : 'default'};">
                                <div class="update-left">
                                    <div class="junk-cat-title-row">
                                        <span class="junk-cat-title">${escapeHtml(g.name)}</span>
                                        ${g.instanceCount > 1 ? `<span class="safety-tag">${g.instanceCount} procesos</span>` : `<span class="safety-tag">PID ${g.leadPid}</span>`}
                                        ${g.cpuPercent >= 5 ? `<span class="safety-tag review">${g.cpuPercent.toFixed(1)}% CPU</span>` : ''}
                                    </div>
                                    <span class="junk-cat-desc" title="${escapeHtml(g.path || '')}">${escapeHtml(g.path || 'Proceso de Windows')} · ${cpuLabel}</span>
                                </div>
                                <div class="update-right">
                                    <span class="junk-item-size">${formatBytes(g.memoryBytes)}</span>
                                    ${
                                        g.instanceCount > 1
                                            ? `<button class="btn btn-danger btn-kill-grp" data-app-name="${escapeHtml(g.name)}">Finalizar app</button>`
                                            : `<button class="btn btn-danger btn-kill-proc" data-pid="${g.leadPid}" data-proc-name="${escapeHtml(g.name)}">Finalizar</button>`
                                    }
                                </div>
                            </div>
                            ${subRows}
                        </section>
                    `;
                })
                .join('');
        } else {
            const procs = (pr?.items || [])
                .filter((p) => !q || p.name.toLowerCase().includes(q))
                .slice()
                .sort(sortComparator);

            listHtml = procs
                .map(
                    (p) => `
                    <div class="update-row">
                        <div class="update-left">
                            <div class="junk-cat-title-row">
                                <span class="junk-cat-title">${escapeHtml(p.name)}</span>
                                <span class="safety-tag">PID ${p.pid}</span>
                                ${p.cpuPercent > 0 ? `<span class="safety-tag ${p.cpuPercent >= 10 ? 'review' : ''}">${p.cpuPercent.toFixed(1)}% CPU</span>` : ''}
                            </div>
                            <span class="junk-cat-desc" title="${escapeHtml(p.path || '')}">${escapeHtml(p.path || 'Proceso de Windows')} · Acumulado ${p.cpuSeconds}s</span>
                        </div>
                        <div class="update-right">
                            <span class="junk-item-size">${formatBytes(p.memoryBytes)}</span>
                            <button class="btn btn-danger btn-kill-proc" data-pid="${p.pid}" data-proc-name="${escapeHtml(p.name)}">Finalizar</button>
                        </div>
                    </div>
                `
                )
                .join('');
        }

        return `
            <main class="main-content">
                <div class="junk-container">
                    ${hwSubTabsHtml}
                    ${pToast}
                    <div class="junk-header">
                        <div>
                            <div class="junk-total-label">Consumo en tiempo real · ${pr?.totalProcesses || 0} procesos activos</div>
                            <div class="junk-total-value">CPU ${pr?.cpuPercent || 0}% · RAM ${ramPct}%</div>
                            <div class="junk-total-sub">${formatBytes(pr?.usedRamBytes || 0)} de ${formatBytes(pr?.totalRamBytes || 0)} en uso</div>
                        </div>
                    </div>
                    <div class="junk-list">${listHtml}</div>
                </div>
            </main>
        `;
    }

    // ---- HARDWARE SPECS SUBTAB ----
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
        url
            ? `<button class="link-btn" data-url="${escapeHtml(url)}">${escapeHtml(label || 'Fabricante')} ${icons.external}</button>`
            : '';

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

    const ramUsedPct =
        h.totalRam > 0 ? Math.min(100, Math.round((h.usedRam / h.totalRam) * 100)) : 0;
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
        .map((d) => {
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
        })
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

    const clockMax = h.cpu?.maxClockMHz
        ? `${(h.cpu.maxClockMHz / 1000).toFixed(2)} GHz máx`
        : '';
    const clockCur = h.cpu?.currentClockMHz
        ? `${(h.cpu.currentClockMHz / 1000).toFixed(2)} GHz actual`
        : '';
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

export function bindHardwareEvents() {
    document.querySelectorAll('[data-hw-subtab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const next = btn.dataset.hwSubtab;
            if (next === state.hwSubTab) return;
            state.hwSubTab = next;
            syncProcTimer();
            if (next === 'processes' && !state.procResult && !state.procLoading) runProcessesCheck();
            else if (next === 'ports' && !state.portsResult && !state.portsLoading) runPortsCheck();
            else if (next === 'specs' && !state.hwResult && !state.hwLoading) runHardwareCheck();
            else triggerRender();
        });
    });

    const procSearch = document.getElementById('proc-search-input');
    if (procSearch) {
        procSearch.addEventListener('input', (e) => {
            state.procQuery = e.target.value;
            triggerRender();
        });
    }

    document.querySelectorAll('[data-proc-group]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.procGroupMode = btn.dataset.procGroup;
            triggerRender();
        });
    });

    document.querySelectorAll('[data-proc-sort]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.procSortBy = btn.dataset.procSort;
            triggerRender();
        });
    });

    document.querySelectorAll('[data-toggle-proc-grp]').forEach((row) => {
        row.addEventListener('click', (e) => {
            if (e.target.closest('button')) return;
            const k = row.dataset.toggleProcGrp;
            if (state.procExpandedGroups.has(k)) state.procExpandedGroups.delete(k);
            else state.procExpandedGroups.add(k);
            triggerRender();
        });
    });

    const toggleProcAuto = document.getElementById('btn-toggle-proc-auto');
    if (toggleProcAuto) {
        toggleProcAuto.addEventListener('click', () => {
            state.procAutoRefresh = !state.procAutoRefresh;
            syncProcTimer();
            triggerRender();
        });
    }

    const dismissProcToast = document.getElementById('btn-dismiss-proc-toast');
    if (dismissProcToast) {
        dismissProcToast.addEventListener('click', () => {
            state.procToast = '';
            triggerRender();
        });
    }

    document.querySelectorAll('.btn-kill-proc').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            handleKillProcess(Number(btn.dataset.pid), btn.dataset.procName, false);
        });
    });

    document.querySelectorAll('.btn-kill-grp').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            handleKillGroup(btn.dataset.appName);
        });
    });

    // Ports events
    const portsSearch = document.getElementById('ports-search-input');
    if (portsSearch) {
        portsSearch.addEventListener('input', (e) => {
            state.portsQuery = e.target.value;
            triggerRender();
        });
    }

    const togglePortsDev = document.getElementById('btn-toggle-ports-dev');
    if (togglePortsDev) {
        togglePortsDev.addEventListener('click', () => {
            state.portsDevOnly = !state.portsDevOnly;
            triggerRender();
        });
    }

    const dismissPortsToast = document.getElementById('btn-dismiss-ports-toast');
    if (dismissPortsToast) {
        dismissPortsToast.addEventListener('click', () => {
            state.portsToast = '';
            triggerRender();
        });
    }

    document.querySelectorAll('.btn-kill-port-proc').forEach((btn) => {
        btn.addEventListener('click', () => {
            handleKillProcess(Number(btn.dataset.pid), btn.dataset.procName, true);
        });
    });

    const retryHwBtn = document.getElementById('btn-retry-hw');
    if (retryHwBtn) retryHwBtn.addEventListener('click', runHardwareCheck);

    const exportHwBtn = document.getElementById('btn-export-hw');
    if (exportHwBtn) exportHwBtn.addEventListener('click', exportHardwareTXT);

    const copyHwBtn = document.getElementById('btn-copy-hw');
    if (copyHwBtn) copyHwBtn.addEventListener('click', copyHardwareSummary);
}
