export namespace main {
	
	export class AppUpdateInfo {
	    currentVersion: string;
	    latestVersion: string;
	    updateAvailable: boolean;
	    releaseUrl: string;
	    installerUrl: string;
	    portableUrl: string;
	    publishedAt: string;
	
	    static createFrom(source: any = {}) {
	        return new AppUpdateInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.currentVersion = source["currentVersion"];
	        this.latestVersion = source["latestVersion"];
	        this.updateAvailable = source["updateAvailable"];
	        this.releaseUrl = source["releaseUrl"];
	        this.installerUrl = source["installerUrl"];
	        this.portableUrl = source["portableUrl"];
	        this.publishedAt = source["publishedAt"];
	    }
	}
	export class AudioHardwareInfo {
	    name: string;
	    manufacturer: string;
	    status: string;
	
	    static createFrom(source: any = {}) {
	        return new AudioHardwareInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.manufacturer = source["manufacturer"];
	        this.status = source["status"];
	    }
	}
	export class BatteryInfo {
	    present: boolean;
	    chargePercent: number;
	    healthPercent: number;
	    designMWh: number;
	    fullChargeMWh: number;
	    status: string;
	
	    static createFrom(source: any = {}) {
	        return new BatteryInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.present = source["present"];
	        this.chargePercent = source["chargePercent"];
	        this.healthPercent = source["healthPercent"];
	        this.designMWh = source["designMWh"];
	        this.fullChargeMWh = source["fullChargeMWh"];
	        this.status = source["status"];
	    }
	}
	export class Breadcrumb {
	    name: string;
	    path: string;
	
	    static createFrom(source: any = {}) {
	        return new Breadcrumb(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.path = source["path"];
	    }
	}
	export class CPUInfo {
	    name: string;
	    manufacturer: string;
	    socket: string;
	    cores: number;
	    threads: number;
	    currentClockMHz: number;
	    maxClockMHz: number;
	    l2CacheKB: number;
	    l3CacheKB: number;
	    loadPercent: number;
	    vendorUrl: string;
	    vendorLabel: string;
	
	    static createFrom(source: any = {}) {
	        return new CPUInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.manufacturer = source["manufacturer"];
	        this.socket = source["socket"];
	        this.cores = source["cores"];
	        this.threads = source["threads"];
	        this.currentClockMHz = source["currentClockMHz"];
	        this.maxClockMHz = source["maxClockMHz"];
	        this.l2CacheKB = source["l2CacheKB"];
	        this.l3CacheKB = source["l3CacheKB"];
	        this.loadPercent = source["loadPercent"];
	        this.vendorUrl = source["vendorUrl"];
	        this.vendorLabel = source["vendorLabel"];
	    }
	}
	export class CategoryStat {
	    id: string;
	    name: string;
	    color: string;
	    size: number;
	    fileCount: number;
	    percent: number;
	
	    static createFrom(source: any = {}) {
	        return new CategoryStat(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.color = source["color"];
	        this.size = source["size"];
	        this.fileCount = source["fileCount"];
	        this.percent = source["percent"];
	    }
	}
	export class CleanRequest {
	    paths: string[];
	    emptyRecycleBin: boolean;
	    sendToRecycleBin: boolean;
	
	    static createFrom(source: any = {}) {
	        return new CleanRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.paths = source["paths"];
	        this.emptyRecycleBin = source["emptyRecycleBin"];
	        this.sendToRecycleBin = source["sendToRecycleBin"];
	    }
	}
	export class CleanResult {
	    freedBytes: number;
	    deletedItems: number;
	    skippedItems: number;
	    errors: string[];
	
	    static createFrom(source: any = {}) {
	        return new CleanResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.freedBytes = source["freedBytes"];
	        this.deletedItems = source["deletedItems"];
	        this.skippedItems = source["skippedItems"];
	        this.errors = source["errors"];
	    }
	}
	export class DependencyStatus {
	    id: string;
	    name: string;
	    description: string;
	    requiredFor: string;
	    installed: boolean;
	    version: string;
	    status: string;
	    canAutoInstall: boolean;
	    actionLabel: string;
	    officialUrl: string;
	
	    static createFrom(source: any = {}) {
	        return new DependencyStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.description = source["description"];
	        this.requiredFor = source["requiredFor"];
	        this.installed = source["installed"];
	        this.version = source["version"];
	        this.status = source["status"];
	        this.canAutoInstall = source["canAutoInstall"];
	        this.actionLabel = source["actionLabel"];
	        this.officialUrl = source["officialUrl"];
	    }
	}
	export class DevArtifactItem {
	    id: string;
	    projectName: string;
	    artifactType: string;
	    ecosystem: string;
	    path: string;
	    projectPath: string;
	    size: number;
	    lastModTime: number;
	    inactiveDays: number;
	    canTrash: boolean;
	
	    static createFrom(source: any = {}) {
	        return new DevArtifactItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.projectName = source["projectName"];
	        this.artifactType = source["artifactType"];
	        this.ecosystem = source["ecosystem"];
	        this.path = source["path"];
	        this.projectPath = source["projectPath"];
	        this.size = source["size"];
	        this.lastModTime = source["lastModTime"];
	        this.inactiveDays = source["inactiveDays"];
	        this.canTrash = source["canTrash"];
	    }
	}
	export class DevProjectsScanResult {
	    scannedRoots: string[];
	    totalSize: number;
	    totalItems: number;
	    elapsedMs: number;
	    items: DevArtifactItem[];
	
	    static createFrom(source: any = {}) {
	        return new DevProjectsScanResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.scannedRoots = source["scannedRoots"];
	        this.totalSize = source["totalSize"];
	        this.totalItems = source["totalItems"];
	        this.elapsedMs = source["elapsedMs"];
	        this.items = this.convertValues(source["items"], DevArtifactItem);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DiskHardwareInfo {
	    model: string;
	    size: number;
	    interfaceType: string;
	    mediaType: string;
	    healthStatus: string;
	    tempC: number;
	    wearPercent: number;
	    powerOnHours: number;
	    firmware: string;
	    serial: string;
	
	    static createFrom(source: any = {}) {
	        return new DiskHardwareInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.model = source["model"];
	        this.size = source["size"];
	        this.interfaceType = source["interfaceType"];
	        this.mediaType = source["mediaType"];
	        this.healthStatus = source["healthStatus"];
	        this.tempC = source["tempC"];
	        this.wearPercent = source["wearPercent"];
	        this.powerOnHours = source["powerOnHours"];
	        this.firmware = source["firmware"];
	        this.serial = source["serial"];
	    }
	}
	export class DriveInfo {
	    path: string;
	    label: string;
	    driveType: string;
	    totalBytes: number;
	    freeBytes: number;
	    usedBytes: number;
	    usedPercent: number;
	
	    static createFrom(source: any = {}) {
	        return new DriveInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.label = source["label"];
	        this.driveType = source["driveType"];
	        this.totalBytes = source["totalBytes"];
	        this.freeBytes = source["freeBytes"];
	        this.usedBytes = source["usedBytes"];
	        this.usedPercent = source["usedPercent"];
	    }
	}
	export class DriverInfo {
	    deviceName: string;
	    deviceClass: string;
	    classLabel: string;
	    manufacturer: string;
	    providerName: string;
	    version: string;
	    date: string;
	    ageDays: number;
	    ageLabel: string;
	    hardwareId: string;
	    shortHardwareId: string;
	    infName: string;
	    isSigned: boolean;
	    signer: string;
	    isInboxDriver: boolean;
	    isPhysical: boolean;
	    status: string;
	    statusLabel: string;
	    isKeyDevice: boolean;
	    catalogUrl: string;
	    vendorUrl: string;
	    vendorLabel: string;
	    updateAvailable: boolean;
	    updateId: string;
	    updateSource: string;
	    updateTitle: string;
	    updateVersion: string;
	    updateVersionDate: string;
	    updateSize: number;
	    rebootRequired: boolean;
	
	    static createFrom(source: any = {}) {
	        return new DriverInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.deviceName = source["deviceName"];
	        this.deviceClass = source["deviceClass"];
	        this.classLabel = source["classLabel"];
	        this.manufacturer = source["manufacturer"];
	        this.providerName = source["providerName"];
	        this.version = source["version"];
	        this.date = source["date"];
	        this.ageDays = source["ageDays"];
	        this.ageLabel = source["ageLabel"];
	        this.hardwareId = source["hardwareId"];
	        this.shortHardwareId = source["shortHardwareId"];
	        this.infName = source["infName"];
	        this.isSigned = source["isSigned"];
	        this.signer = source["signer"];
	        this.isInboxDriver = source["isInboxDriver"];
	        this.isPhysical = source["isPhysical"];
	        this.status = source["status"];
	        this.statusLabel = source["statusLabel"];
	        this.isKeyDevice = source["isKeyDevice"];
	        this.catalogUrl = source["catalogUrl"];
	        this.vendorUrl = source["vendorUrl"];
	        this.vendorLabel = source["vendorLabel"];
	        this.updateAvailable = source["updateAvailable"];
	        this.updateId = source["updateId"];
	        this.updateSource = source["updateSource"];
	        this.updateTitle = source["updateTitle"];
	        this.updateVersion = source["updateVersion"];
	        this.updateVersionDate = source["updateVersionDate"];
	        this.updateSize = source["updateSize"];
	        this.rebootRequired = source["rebootRequired"];
	    }
	}
	export class DriverInstallRequest {
	    updateIds: string[];
	    label: string;
	    createRestorePoint: boolean;
	
	    static createFrom(source: any = {}) {
	        return new DriverInstallRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.updateIds = source["updateIds"];
	        this.label = source["label"];
	        this.createRestorePoint = source["createRestorePoint"];
	    }
	}
	export class WindowsUpdateDriver {
	    updateId: string;
	    title: string;
	    description: string;
	    driverClass: string;
	    driverModel: string;
	    driverHardwareId: string;
	    shortHardwareId: string;
	    driverManufacturer: string;
	    driverVerDate: string;
	    isMandatory: boolean;
	    rebootRequired: boolean;
	    sizeBytes: number;
	
	    static createFrom(source: any = {}) {
	        return new WindowsUpdateDriver(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.updateId = source["updateId"];
	        this.title = source["title"];
	        this.description = source["description"];
	        this.driverClass = source["driverClass"];
	        this.driverModel = source["driverModel"];
	        this.driverHardwareId = source["driverHardwareId"];
	        this.shortHardwareId = source["shortHardwareId"];
	        this.driverManufacturer = source["driverManufacturer"];
	        this.driverVerDate = source["driverVerDate"];
	        this.isMandatory = source["isMandatory"];
	        this.rebootRequired = source["rebootRequired"];
	        this.sizeBytes = source["sizeBytes"];
	    }
	}
	export class HardwareDriverGroup {
	    classId: string;
	    classLabel: string;
	    isKeyGroup: boolean;
	    updatesCount: number;
	    obsoleteCount: number;
	    drivers: DriverInfo[];
	
	    static createFrom(source: any = {}) {
	        return new HardwareDriverGroup(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.classId = source["classId"];
	        this.classLabel = source["classLabel"];
	        this.isKeyGroup = source["isKeyGroup"];
	        this.updatesCount = source["updatesCount"];
	        this.obsoleteCount = source["obsoleteCount"];
	        this.drivers = this.convertValues(source["drivers"], DriverInfo);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ProblemDevice {
	    name: string;
	    classLabel: string;
	    manufacturer: string;
	    detectedVendor: string;
	    hardwareId: string;
	    shortHardwareId: string;
	    errorCode: number;
	    errorTitle: string;
	    errorSolution: string;
	    catalogUrl: string;
	    vendorUrl: string;
	    vendorLabel: string;
	    updateAvailable: boolean;
	    updateId: string;
	    updateSource: string;
	    updateTitle: string;
	    updateVersion: string;
	    updateSize: number;
	
	    static createFrom(source: any = {}) {
	        return new ProblemDevice(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.classLabel = source["classLabel"];
	        this.manufacturer = source["manufacturer"];
	        this.detectedVendor = source["detectedVendor"];
	        this.hardwareId = source["hardwareId"];
	        this.shortHardwareId = source["shortHardwareId"];
	        this.errorCode = source["errorCode"];
	        this.errorTitle = source["errorTitle"];
	        this.errorSolution = source["errorSolution"];
	        this.catalogUrl = source["catalogUrl"];
	        this.vendorUrl = source["vendorUrl"];
	        this.vendorLabel = source["vendorLabel"];
	        this.updateAvailable = source["updateAvailable"];
	        this.updateId = source["updateId"];
	        this.updateSource = source["updateSource"];
	        this.updateTitle = source["updateTitle"];
	        this.updateVersion = source["updateVersion"];
	        this.updateSize = source["updateSize"];
	    }
	}
	export class DriverScanResult {
	    totalDrivers: number;
	    problemCount: number;
	    veryObsoleteCount: number;
	    agingCount: number;
	    unsignedCount: number;
	    pendingUpdates: number;
	    elapsedMs: number;
	    problemDevices: ProblemDevice[];
	    items: DriverInfo[];
	    groups: HardwareDriverGroup[];
	    unmatchedUpdates: WindowsUpdateDriver[];
	
	    static createFrom(source: any = {}) {
	        return new DriverScanResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.totalDrivers = source["totalDrivers"];
	        this.problemCount = source["problemCount"];
	        this.veryObsoleteCount = source["veryObsoleteCount"];
	        this.agingCount = source["agingCount"];
	        this.unsignedCount = source["unsignedCount"];
	        this.pendingUpdates = source["pendingUpdates"];
	        this.elapsedMs = source["elapsedMs"];
	        this.problemDevices = this.convertValues(source["problemDevices"], ProblemDevice);
	        this.items = this.convertValues(source["items"], DriverInfo);
	        this.groups = this.convertValues(source["groups"], HardwareDriverGroup);
	        this.unmatchedUpdates = this.convertValues(source["unmatchedUpdates"], WindowsUpdateDriver);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DriverStorePackage {
	    publishedName: string;
	    originalName: string;
	    provider: string;
	    className: string;
	    version: string;
	    date: string;
	    sizeBytes: number;
	    inUse: boolean;
	
	    static createFrom(source: any = {}) {
	        return new DriverStorePackage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.publishedName = source["publishedName"];
	        this.originalName = source["originalName"];
	        this.provider = source["provider"];
	        this.className = source["className"];
	        this.version = source["version"];
	        this.date = source["date"];
	        this.sizeBytes = source["sizeBytes"];
	        this.inUse = source["inUse"];
	    }
	}
	export class DriverStoreReport {
	    totalPackages: number;
	    unusedPackages: number;
	    reclaimableBytes: number;
	    elapsedMs: number;
	    items: DriverStorePackage[];
	
	    static createFrom(source: any = {}) {
	        return new DriverStoreReport(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.totalPackages = source["totalPackages"];
	        this.unusedPackages = source["unusedPackages"];
	        this.reclaimableBytes = source["reclaimableBytes"];
	        this.elapsedMs = source["elapsedMs"];
	        this.items = this.convertValues(source["items"], DriverStorePackage);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DriverUpdateCheckResult {
	    availableCount: number;
	    elapsedMs: number;
	    error: string;
	    updates: WindowsUpdateDriver[];
	
	    static createFrom(source: any = {}) {
	        return new DriverUpdateCheckResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.availableCount = source["availableCount"];
	        this.elapsedMs = source["elapsedMs"];
	        this.error = source["error"];
	        this.updates = this.convertValues(source["updates"], WindowsUpdateDriver);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DuplicateFile {
	    name: string;
	    path: string;
	    dir: string;
	    modTime: number;
	
	    static createFrom(source: any = {}) {
	        return new DuplicateFile(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.path = source["path"];
	        this.dir = source["dir"];
	        this.modTime = source["modTime"];
	    }
	}
	export class DuplicateGroup {
	    id: string;
	    size: number;
	    wastedBytes: number;
	    count: number;
	    category: string;
	    isImage: boolean;
	    files: DuplicateFile[];
	
	    static createFrom(source: any = {}) {
	        return new DuplicateGroup(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.size = source["size"];
	        this.wastedBytes = source["wastedBytes"];
	        this.count = source["count"];
	        this.category = source["category"];
	        this.isImage = source["isImage"];
	        this.files = this.convertValues(source["files"], DuplicateFile);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class DuplicateScanResult {
	    rootPath: string;
	    totalGroups: number;
	    totalDuplicateFiles: number;
	    totalWastedBytes: number;
	    elapsedMs: number;
	    groups: DuplicateGroup[];
	
	    static createFrom(source: any = {}) {
	        return new DuplicateScanResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.rootPath = source["rootPath"];
	        this.totalGroups = source["totalGroups"];
	        this.totalDuplicateFiles = source["totalDuplicateFiles"];
	        this.totalWastedBytes = source["totalWastedBytes"];
	        this.elapsedMs = source["elapsedMs"];
	        this.groups = this.convertValues(source["groups"], DuplicateGroup);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ItemView {
	    name: string;
	    path: string;
	    size: number;
	    isDir: boolean;
	    fileCount: number;
	    dirCount: number;
	    percentOfParent: number;
	    percentOfRoot: number;
	    modTime: number;
	    deltaBytes: number;
	    hasDelta: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ItemView(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.path = source["path"];
	        this.size = source["size"];
	        this.isDir = source["isDir"];
	        this.fileCount = source["fileCount"];
	        this.dirCount = source["dirCount"];
	        this.percentOfParent = source["percentOfParent"];
	        this.percentOfRoot = source["percentOfRoot"];
	        this.modTime = source["modTime"];
	        this.deltaBytes = source["deltaBytes"];
	        this.hasDelta = source["hasDelta"];
	    }
	}
	export class FolderView {
	    path: string;
	    name: string;
	    parentPath: string;
	    rootPath: string;
	    breadcrumbs: Breadcrumb[];
	    totalSize: number;
	    rootTotalSize: number;
	    fileCount: number;
	    dirCount: number;
	    errorCount: number;
	    elapsedMs: number;
	    cancelled: boolean;
	    prevScanAt: number;
	    rootDeltaBytes: number;
	    categories: CategoryStat[];
	    items: ItemView[];
	
	    static createFrom(source: any = {}) {
	        return new FolderView(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.name = source["name"];
	        this.parentPath = source["parentPath"];
	        this.rootPath = source["rootPath"];
	        this.breadcrumbs = this.convertValues(source["breadcrumbs"], Breadcrumb);
	        this.totalSize = source["totalSize"];
	        this.rootTotalSize = source["rootTotalSize"];
	        this.fileCount = source["fileCount"];
	        this.dirCount = source["dirCount"];
	        this.errorCount = source["errorCount"];
	        this.elapsedMs = source["elapsedMs"];
	        this.cancelled = source["cancelled"];
	        this.prevScanAt = source["prevScanAt"];
	        this.rootDeltaBytes = source["rootDeltaBytes"];
	        this.categories = this.convertValues(source["categories"], CategoryStat);
	        this.items = this.convertValues(source["items"], ItemView);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class GPUInfo {
	    name: string;
	    processor: string;
	    adapterRam: number;
	    resolution: string;
	    refreshRate: number;
	    tempC: number;
	    driverVersion: string;
	    driverDate: string;
	    vendorUrl: string;
	    vendorLabel: string;
	
	    static createFrom(source: any = {}) {
	        return new GPUInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.processor = source["processor"];
	        this.adapterRam = source["adapterRam"];
	        this.resolution = source["resolution"];
	        this.refreshRate = source["refreshRate"];
	        this.tempC = source["tempC"];
	        this.driverVersion = source["driverVersion"];
	        this.driverDate = source["driverDate"];
	        this.vendorUrl = source["vendorUrl"];
	        this.vendorLabel = source["vendorLabel"];
	    }
	}
	
	export class IconRequest {
	    id: string;
	    icon: string;
	    command: string;
	
	    static createFrom(source: any = {}) {
	        return new IconRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.icon = source["icon"];
	        this.command = source["command"];
	    }
	}
	export class InstalledApp {
	    id: string;
	    name: string;
	    publisher: string;
	    version: string;
	    sizeBytes: number;
	    installDate: string;
	    installLocation: string;
	    uninstallString: string;
	    quietUninstallString: string;
	    displayIcon: string;
	    isUserScoped: boolean;
	    icon: string;
	
	    static createFrom(source: any = {}) {
	        return new InstalledApp(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.publisher = source["publisher"];
	        this.version = source["version"];
	        this.sizeBytes = source["sizeBytes"];
	        this.installDate = source["installDate"];
	        this.installLocation = source["installLocation"];
	        this.uninstallString = source["uninstallString"];
	        this.quietUninstallString = source["quietUninstallString"];
	        this.displayIcon = source["displayIcon"];
	        this.isUserScoped = source["isUserScoped"];
	        this.icon = source["icon"];
	    }
	}
	export class InstalledAppsResult {
	    totalCount: number;
	    totalSizeBytes: number;
	    elapsedMs: number;
	    items: InstalledApp[];
	
	    static createFrom(source: any = {}) {
	        return new InstalledAppsResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.totalCount = source["totalCount"];
	        this.totalSizeBytes = source["totalSizeBytes"];
	        this.elapsedMs = source["elapsedMs"];
	        this.items = this.convertValues(source["items"], InstalledApp);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class JunkItem {
	    id: string;
	    name: string;
	    path: string;
	    size: number;
	    fileCount: number;
	    isDir: boolean;
	    isSpecial: boolean;
	    safeDelete: boolean;
	    reason: string;
	    modTime: number;
	
	    static createFrom(source: any = {}) {
	        return new JunkItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.path = source["path"];
	        this.size = source["size"];
	        this.fileCount = source["fileCount"];
	        this.isDir = source["isDir"];
	        this.isSpecial = source["isSpecial"];
	        this.safeDelete = source["safeDelete"];
	        this.reason = source["reason"];
	        this.modTime = source["modTime"];
	    }
	}
	export class JunkCategory {
	    id: string;
	    name: string;
	    description: string;
	    safety: string;
	    totalSize: number;
	    fileCount: number;
	    items: JunkItem[];
	
	    static createFrom(source: any = {}) {
	        return new JunkCategory(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.description = source["description"];
	        this.safety = source["safety"];
	        this.totalSize = source["totalSize"];
	        this.fileCount = source["fileCount"];
	        this.items = this.convertValues(source["items"], JunkItem);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class JunkScanResult {
	    totalSize: number;
	    totalFiles: number;
	    elapsedMs: number;
	    categories: JunkCategory[];
	
	    static createFrom(source: any = {}) {
	        return new JunkScanResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.totalSize = source["totalSize"];
	        this.totalFiles = source["totalFiles"];
	        this.elapsedMs = source["elapsedMs"];
	        this.categories = this.convertValues(source["categories"], JunkCategory);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ListeningPortInfo {
	    port: number;
	    protocol: string;
	    localAddress: string;
	    pid: number;
	    processName: string;
	    processPath: string;
	
	    static createFrom(source: any = {}) {
	        return new ListeningPortInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.port = source["port"];
	        this.protocol = source["protocol"];
	        this.localAddress = source["localAddress"];
	        this.pid = source["pid"];
	        this.processName = source["processName"];
	        this.processPath = source["processPath"];
	    }
	}
	export class ManufacturerUpdater {
	    vendor: string;
	    toolName: string;
	    description: string;
	    wingetId: string;
	    officialUrl: string;
	    matchedFor: string;
	    isInstalled: boolean;
	    launchCmd: string;
	
	    static createFrom(source: any = {}) {
	        return new ManufacturerUpdater(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.vendor = source["vendor"];
	        this.toolName = source["toolName"];
	        this.description = source["description"];
	        this.wingetId = source["wingetId"];
	        this.officialUrl = source["officialUrl"];
	        this.matchedFor = source["matchedFor"];
	        this.isInstalled = source["isInstalled"];
	        this.launchCmd = source["launchCmd"];
	    }
	}
	export class MotherboardInfo {
	    manufacturer: string;
	    product: string;
	    version: string;
	    serial: string;
	    biosVendor: string;
	    biosVersion: string;
	    biosDate: string;
	    vendorUrl: string;
	    vendorLabel: string;
	
	    static createFrom(source: any = {}) {
	        return new MotherboardInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.manufacturer = source["manufacturer"];
	        this.product = source["product"];
	        this.version = source["version"];
	        this.serial = source["serial"];
	        this.biosVendor = source["biosVendor"];
	        this.biosVersion = source["biosVersion"];
	        this.biosDate = source["biosDate"];
	        this.vendorUrl = source["vendorUrl"];
	        this.vendorLabel = source["vendorLabel"];
	    }
	}
	export class NetHardwareInfo {
	    name: string;
	    manufacturer: string;
	    macAddress: string;
	    speedMbps: number;
	    ipv4: string;
	    status: string;
	    vendorUrl: string;
	    vendorLabel: string;
	
	    static createFrom(source: any = {}) {
	        return new NetHardwareInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.manufacturer = source["manufacturer"];
	        this.macAddress = source["macAddress"];
	        this.speedMbps = source["speedMbps"];
	        this.ipv4 = source["ipv4"];
	        this.status = source["status"];
	        this.vendorUrl = source["vendorUrl"];
	        this.vendorLabel = source["vendorLabel"];
	    }
	}
	export class PortListResult {
	    totalPorts: number;
	    elapsedMs: number;
	    items: ListeningPortInfo[];
	
	    static createFrom(source: any = {}) {
	        return new PortListResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.totalPorts = source["totalPorts"];
	        this.elapsedMs = source["elapsedMs"];
	        this.items = this.convertValues(source["items"], ListeningPortInfo);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class ProcessInfo {
	    pid: number;
	    name: string;
	    memoryBytes: number;
	    cpuSeconds: number;
	    cpuPercent: number;
	    path: string;
	
	    static createFrom(source: any = {}) {
	        return new ProcessInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.pid = source["pid"];
	        this.name = source["name"];
	        this.memoryBytes = source["memoryBytes"];
	        this.cpuSeconds = source["cpuSeconds"];
	        this.cpuPercent = source["cpuPercent"];
	        this.path = source["path"];
	    }
	}
	export class ProcessGroup {
	    name: string;
	    instanceCount: number;
	    memoryBytes: number;
	    cpuPercent: number;
	    cpuSeconds: number;
	    path: string;
	    leadPid: number;
	    processes: ProcessInfo[];
	
	    static createFrom(source: any = {}) {
	        return new ProcessGroup(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.instanceCount = source["instanceCount"];
	        this.memoryBytes = source["memoryBytes"];
	        this.cpuPercent = source["cpuPercent"];
	        this.cpuSeconds = source["cpuSeconds"];
	        this.path = source["path"];
	        this.leadPid = source["leadPid"];
	        this.processes = this.convertValues(source["processes"], ProcessInfo);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class ProcessListResult {
	    totalProcesses: number;
	    usedRamBytes: number;
	    totalRamBytes: number;
	    cpuPercent: number;
	    items: ProcessInfo[];
	    groups: ProcessGroup[];
	
	    static createFrom(source: any = {}) {
	        return new ProcessListResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.totalProcesses = source["totalProcesses"];
	        this.usedRamBytes = source["usedRamBytes"];
	        this.totalRamBytes = source["totalRamBytes"];
	        this.cpuPercent = source["cpuPercent"];
	        this.items = this.convertValues(source["items"], ProcessInfo);
	        this.groups = this.convertValues(source["groups"], ProcessGroup);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class RAMStick {
	    capacity: number;
	    speedMHz: number;
	    memType: string;
	    voltageMV: number;
	    manufacturer: string;
	    partNumber: string;
	    slot: string;
	
	    static createFrom(source: any = {}) {
	        return new RAMStick(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.capacity = source["capacity"];
	        this.speedMHz = source["speedMHz"];
	        this.memType = source["memType"];
	        this.voltageMV = source["voltageMV"];
	        this.manufacturer = source["manufacturer"];
	        this.partNumber = source["partNumber"];
	        this.slot = source["slot"];
	    }
	}
	export class SingleDeviceUpdateRequest {
	    hardwareId: string;
	    shortHardwareId: string;
	    deviceName: string;
	    currentVersion: string;
	    currentDate: string;
	    forceReinstall: boolean;
	    createRestorePoint: boolean;
	
	    static createFrom(source: any = {}) {
	        return new SingleDeviceUpdateRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.hardwareId = source["hardwareId"];
	        this.shortHardwareId = source["shortHardwareId"];
	        this.deviceName = source["deviceName"];
	        this.currentVersion = source["currentVersion"];
	        this.currentDate = source["currentDate"];
	        this.forceReinstall = source["forceReinstall"];
	        this.createRestorePoint = source["createRestorePoint"];
	    }
	}
	export class SoftwareBatchResult {
	    totalRequested: number;
	    succeededCount: number;
	    failedCount: number;
	    cancelled: boolean;
	    succeededIds: string[];
	    message: string;
	
	    static createFrom(source: any = {}) {
	        return new SoftwareBatchResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.totalRequested = source["totalRequested"];
	        this.succeededCount = source["succeededCount"];
	        this.failedCount = source["failedCount"];
	        this.cancelled = source["cancelled"];
	        this.succeededIds = source["succeededIds"];
	        this.message = source["message"];
	    }
	}
	export class SoftwarePackageTarget {
	    id: string;
	    name: string;
	
	    static createFrom(source: any = {}) {
	        return new SoftwarePackageTarget(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	    }
	}
	export class SoftwareUpdate {
	    name: string;
	    id: string;
	    currentVer: string;
	    availableVer: string;
	    source: string;
	    status: string;
	    statusLabel: string;
	
	    static createFrom(source: any = {}) {
	        return new SoftwareUpdate(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.id = source["id"];
	        this.currentVer = source["currentVer"];
	        this.availableVer = source["availableVer"];
	        this.source = source["source"];
	        this.status = source["status"];
	        this.statusLabel = source["statusLabel"];
	    }
	}
	export class SoftwareScanResult {
	    wingetAvailable: boolean;
	    totalOutdated: number;
	    veryObsoleteCount: number;
	    elapsedMs: number;
	    error: string;
	    items: SoftwareUpdate[];
	
	    static createFrom(source: any = {}) {
	        return new SoftwareScanResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.wingetAvailable = source["wingetAvailable"];
	        this.totalOutdated = source["totalOutdated"];
	        this.veryObsoleteCount = source["veryObsoleteCount"];
	        this.elapsedMs = source["elapsedMs"];
	        this.error = source["error"];
	        this.items = this.convertValues(source["items"], SoftwareUpdate);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class StartupItem {
	    id: string;
	    name: string;
	    command: string;
	    scope: string;
	    enabled: boolean;
	    icon: string;
	
	    static createFrom(source: any = {}) {
	        return new StartupItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.command = source["command"];
	        this.scope = source["scope"];
	        this.enabled = source["enabled"];
	        this.icon = source["icon"];
	    }
	}
	export class StartupListResult {
	    totalCount: number;
	    enabledCount: number;
	    elapsedMs: number;
	    items: StartupItem[];
	
	    static createFrom(source: any = {}) {
	        return new StartupListResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.totalCount = source["totalCount"];
	        this.enabledCount = source["enabledCount"];
	        this.elapsedMs = source["elapsedMs"];
	        this.items = this.convertValues(source["items"], StartupItem);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class StoreApp {
	    name: string;
	    packageFullName: string;
	    publisher: string;
	    version: string;
	
	    static createFrom(source: any = {}) {
	        return new StoreApp(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.packageFullName = source["packageFullName"];
	        this.publisher = source["publisher"];
	        this.version = source["version"];
	    }
	}
	export class StoreAppsResult {
	    totalCount: number;
	    elapsedMs: number;
	    items: StoreApp[];
	
	    static createFrom(source: any = {}) {
	        return new StoreAppsResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.totalCount = source["totalCount"];
	        this.elapsedMs = source["elapsedMs"];
	        this.items = this.convertValues(source["items"], StoreApp);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SystemDiagnostics {
	    appVersion: string;
	    isAdmin: boolean;
	    explorerMenuEnabled: boolean;
	    missingCritical: number;
	    missingOptional: number;
	    allCoreReady: boolean;
	    items: DependencyStatus[];
	
	    static createFrom(source: any = {}) {
	        return new SystemDiagnostics(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.appVersion = source["appVersion"];
	        this.isAdmin = source["isAdmin"];
	        this.explorerMenuEnabled = source["explorerMenuEnabled"];
	        this.missingCritical = source["missingCritical"];
	        this.missingOptional = source["missingOptional"];
	        this.allCoreReady = source["allCoreReady"];
	        this.items = this.convertValues(source["items"], DependencyStatus);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SystemHardwareReport {
	    computerName: string;
	    systemVendor: string;
	    systemModel: string;
	    systemSerial: string;
	    systemUrl: string;
	    osName: string;
	    osVersion: string;
	    osBuild: string;
	    osArch: string;
	    uptimeLabel: string;
	    totalRam: number;
	    freeRam: number;
	    usedRam: number;
	    ramSlots: number;
	    battery: BatteryInfo;
	    cpu: CPUInfo;
	    gpus: GPUInfo[];
	    ramSticks: RAMStick[];
	    motherboard: MotherboardInfo;
	    disks: DiskHardwareInfo[];
	    network: NetHardwareInfo[];
	    audio: AudioHardwareInfo[];
	    updaters: ManufacturerUpdater[];
	    elapsedMs: number;
	
	    static createFrom(source: any = {}) {
	        return new SystemHardwareReport(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.computerName = source["computerName"];
	        this.systemVendor = source["systemVendor"];
	        this.systemModel = source["systemModel"];
	        this.systemSerial = source["systemSerial"];
	        this.systemUrl = source["systemUrl"];
	        this.osName = source["osName"];
	        this.osVersion = source["osVersion"];
	        this.osBuild = source["osBuild"];
	        this.osArch = source["osArch"];
	        this.uptimeLabel = source["uptimeLabel"];
	        this.totalRam = source["totalRam"];
	        this.freeRam = source["freeRam"];
	        this.usedRam = source["usedRam"];
	        this.ramSlots = source["ramSlots"];
	        this.battery = this.convertValues(source["battery"], BatteryInfo);
	        this.cpu = this.convertValues(source["cpu"], CPUInfo);
	        this.gpus = this.convertValues(source["gpus"], GPUInfo);
	        this.ramSticks = this.convertValues(source["ramSticks"], RAMStick);
	        this.motherboard = this.convertValues(source["motherboard"], MotherboardInfo);
	        this.disks = this.convertValues(source["disks"], DiskHardwareInfo);
	        this.network = this.convertValues(source["network"], NetHardwareInfo);
	        this.audio = this.convertValues(source["audio"], AudioHardwareInfo);
	        this.updaters = this.convertValues(source["updaters"], ManufacturerUpdater);
	        this.elapsedMs = source["elapsedMs"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SystemSpaceItem {
	    id: string;
	    name: string;
	    path: string;
	    size: number;
	    description: string;
	    actionId: string;
	    actionLabel: string;
	    safetyNote: string;
	
	    static createFrom(source: any = {}) {
	        return new SystemSpaceItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.path = source["path"];
	        this.size = source["size"];
	        this.description = source["description"];
	        this.actionId = source["actionId"];
	        this.actionLabel = source["actionLabel"];
	        this.safetyNote = source["safetyNote"];
	    }
	}
	export class SystemSpaceReport {
	    totalBytes: number;
	    hibernationEnabled: boolean;
	    elapsedMs: number;
	    items: SystemSpaceItem[];
	
	    static createFrom(source: any = {}) {
	        return new SystemSpaceReport(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.totalBytes = source["totalBytes"];
	        this.hibernationEnabled = source["hibernationEnabled"];
	        this.elapsedMs = source["elapsedMs"];
	        this.items = this.convertValues(source["items"], SystemSpaceItem);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class UpgradeResult {
	    success: boolean;
	    message: string;
	
	    static createFrom(source: any = {}) {
	        return new UpgradeResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.success = source["success"];
	        this.message = source["message"];
	    }
	}

}

