export const PAGE_SIZE = 250;
export const DUP_PAGE_SIZE = 60;

export const state = {
    theme: localStorage.getItem('weight-theme') || 'dark',
    activeTab: 'home', // 'home' | 'disks' | 'duplicates' | 'junk' | 'apps' | 'updates' | 'hardware'

    // System Diagnostics, Dependencies & Self-Updater
    sysDiag: null,
    sysDiagLoading: false,
    sysInstallingId: '',
    sysToast: '',
    showDiagModal: false,
    appUpdate: null,
    appUpdating: false,
    savedSnapshots: {},

    // Disk explorer
    drives: [],
    selectedRoot: '',
    scanning: false,
    progress: null,
    view: null,
    error: '',
    searchQuery: '',
    onlyFolders: false,
    diskMode: 'browse', // 'browse' | 'treemap' | 'top100' | 'old' | 'empty'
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
    dupCategory: 'all', // 'all' | 'images' | 'videos' | 'docs' | 'archives' | 'code' | 'other'
    dupSelected: new Set(),
    dupExpanded: new Set(),
    dupPreviews: {}, // path -> dataURI
    dupVisibleLimit: DUP_PAGE_SIZE,
    dupLastClean: null,
    showDupConfirm: false,

    // Junk, Dev Cleaner & System Space
    junkSubTab: 'caches', // 'caches' | 'dev' | 'system'
    junkScanning: false,
    junkCleaning: false,
    junkResult: null,
    junkError: '',
    junkSelected: new Set(),
    junkExpanded: new Set(),
    junkLastClean: null,
    showCleanConfirm: false,

    devScanning: false,
    devCleaning: false,
    devCustomRoot: '',
    devResult: null,
    devError: '',
    devSelected: new Set(),
    devToast: '',

    sysSpaceLoading: false,
    sysSpaceResult: null,
    sysSpaceError: '',
    sysSpaceToast: '',
    sysSpaceBusy: false,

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

    // Hardware, Live Processes & Local Ports
    hwSubTab: 'specs', // 'specs' | 'processes' | 'ports'
    hwLoading: false,
    hwResult: null,
    hwError: '',
    hwCopied: false,

    procLoading: false,
    procResult: null,
    procError: '',
    procAutoRefresh: false,
    procGroupMode: 'grouped', // 'grouped' | 'flat'
    procSortBy: 'ram', // 'ram' | 'cpu'
    procExpandedGroups: new Set(),
    procToast: '',
    procQuery: '',

    portsLoading: false,
    portsResult: null,
    portsError: '',
    portsQuery: '',
    portsDevOnly: false,
    portsToast: '',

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

let renderFn = () => {};

export function registerRender(fn) {
    renderFn = fn;
}

export function triggerRender() {
    renderFn();
}
