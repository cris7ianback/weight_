package com.cris7ianback.weight.core

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.File
import java.util.Locale
import kotlin.coroutines.coroutineContext

data class FileEntry(
    val name: String,
    val path: String,
    val dirPath: String,
    val size: Long,
    val lastModified: Long,
)

data class DirNode(
    val name: String,
    val path: String,
    val parent: DirNode?,
    val lastModified: Long,
    var totalSize: Long = 0L,
    var fileCount: Long = 0L,
    var dirCount: Long = 0L,
    val subdirs: MutableList<DirNode> = mutableListOf(),
    val files: MutableList<FileEntry> = mutableListOf(),
)

data class ScanProgress(
    val scannedBytes: Long,
    val scannedFiles: Long,
    val scannedDirs: Long,
    val currentPath: String,
)

data class ItemView(
    val name: String,
    val path: String,
    val parentDir: String,
    val size: Long,
    val isDir: Boolean,
    val fileCount: Long,
    val dirCount: Long,
    val percent: Float,
    val lastModified: Long,
)

data class CategoryBreakdown(
    val name: String,
    val size: Long,
    val fileCount: Long,
    val percent: Float,
)

class ScanResult(
    val root: DirNode,
    val index: Map<String, DirNode>,
    val elapsedMs: Long,
) {
    fun buildFolderView(path: String): Pair<DirNode, List<ItemView>> {
        val node = index[path] ?: root
        val parentSize = node.totalSize.coerceAtLeast(1L)
        val items = ArrayList<ItemView>(node.subdirs.size + node.files.size)

        for (sub in node.subdirs) {
            items.add(
                ItemView(
                    name = sub.name,
                    path = sub.path,
                    parentDir = node.path,
                    size = sub.totalSize,
                    isDir = true,
                    fileCount = sub.fileCount,
                    dirCount = sub.dirCount,
                    percent = (sub.totalSize.toFloat() / parentSize.toFloat()) * 100f,
                    lastModified = sub.lastModified,
                )
            )
        }
        for (f in node.files) {
            items.add(
                ItemView(
                    name = f.name,
                    path = f.path,
                    parentDir = node.path,
                    size = f.size,
                    isDir = false,
                    fileCount = 1L,
                    dirCount = 0L,
                    percent = (f.size.toFloat() / parentSize.toFloat()) * 100f,
                    lastModified = f.lastModified,
                )
            )
        }
        items.sortWith(compareByDescending<ItemView> { it.size }.thenBy { it.name.lowercase(Locale.US) })
        return node to items
    }

    fun getBreadcrumbs(path: String): List<Pair<String, String>> {
        val chain = mutableListOf<DirNode>()
        var cur: DirNode? = index[path] ?: root
        while (cur != null) {
            chain.add(cur)
            cur = cur.parent
        }
        chain.reverse()
        return chain.map { it.name to it.path }
    }

    fun getAllFiles(): List<FileEntry> {
        val all = mutableListOf<FileEntry>()
        fun walk(n: DirNode) {
            all.addAll(n.files)
            for (s in n.subdirs) walk(s)
        }
        walk(root)
        return all
    }

    fun getLargestFiles(limit: Int = 100): List<ItemView> {
        val sorted = getAllFiles().filter { it.size > 0L }.sortedByDescending { it.size }.take(limit)
        val maxSz = (sorted.firstOrNull()?.size ?: 1L).coerceAtLeast(1L)
        return sorted.map { f ->
            ItemView(
                name = f.name,
                path = f.path,
                parentDir = f.dirPath,
                size = f.size,
                isDir = false,
                fileCount = 1L,
                dirCount = 0L,
                percent = (f.size.toFloat() / maxSz.toFloat()) * 100f,
                lastModified = f.lastModified,
            )
        }
    }

    fun getOldLargeFiles(minBytes: Long = 5L * 1024 * 1024, olderThanDays: Int = 180, limit: Int = 100): List<ItemView> {
        val cutoff = System.currentTimeMillis() - olderThanDays.toLong() * 86_400_000L
        val sorted = getAllFiles()
            .filter { it.size >= minBytes && it.lastModified in 1..cutoff }
            .sortedByDescending { it.size }
            .take(limit)
        val maxSz = (sorted.firstOrNull()?.size ?: 1L).coerceAtLeast(1L)
        return sorted.map { f ->
            ItemView(
                name = f.name,
                path = f.path,
                parentDir = f.dirPath,
                size = f.size,
                isDir = false,
                fileCount = 1L,
                dirCount = 0L,
                percent = (f.size.toFloat() / maxSz.toFloat()) * 100f,
                lastModified = f.lastModified,
            )
        }
    }

    fun getEmptyDirs(limit: Int = 200): List<ItemView> {
        val empty = mutableListOf<ItemView>()
        fun walk(n: DirNode) {
            if (empty.size >= limit) return
            if (n !== root && n.fileCount == 0L && n.dirCount == 0L) {
                empty.add(
                    ItemView(
                        name = n.name,
                        path = n.path,
                        parentDir = n.parent?.path ?: root.path,
                        size = 0L,
                        isDir = true,
                        fileCount = 0L,
                        dirCount = 0L,
                        percent = 0f,
                        lastModified = n.lastModified,
                    )
                )
                return
            }
            for (s in n.subdirs) walk(s)
        }
        walk(root)
        return empty
    }

    fun searchGlobal(query: String, limit: Int = 200): List<ItemView> {
        val q = query.trim().lowercase(Locale.US)
        if (q.isEmpty()) return emptyList()
        val isExt = q.startsWith("*.")
        val extSuffix = if (isExt) q.substring(1) else ""

        fun matches(name: String): Boolean {
            val lower = name.lowercase(Locale.US)
            return if (isExt) lower.endsWith(extSuffix) else lower.contains(q)
        }

        val found = mutableListOf<ItemView>()
        fun walk(n: DirNode) {
            if (n !== root && matches(n.name)) {
                found.add(
                    ItemView(
                        name = n.name,
                        path = n.path,
                        parentDir = n.parent?.path ?: root.path,
                        size = n.totalSize,
                        isDir = true,
                        fileCount = n.fileCount,
                        dirCount = n.dirCount,
                        percent = 0f,
                        lastModified = n.lastModified,
                    )
                )
            }
            for (f in n.files) {
                if (matches(f.name)) {
                    found.add(
                        ItemView(
                            name = f.name,
                            path = f.path,
                            parentDir = f.dirPath,
                            size = f.size,
                            isDir = false,
                            fileCount = 1L,
                            dirCount = 0L,
                            percent = 0f,
                            lastModified = f.lastModified,
                        )
                    )
                }
            }
            for (s in n.subdirs) walk(s)
        }
        walk(root)

        val sorted = found.sortedByDescending { it.size }.take(limit)
        val maxSz = (sorted.firstOrNull()?.size ?: 1L).coerceAtLeast(1L)
        return sorted.map { it.copy(percent = (it.size.toFloat() / maxSz.toFloat()) * 100f) }
    }

    fun getCategoryBreakdown(): List<CategoryBreakdown> {
        val sizes = mutableMapOf<String, Long>()
        val counts = mutableMapOf<String, Long>()
        var total = 0L
        for (f in getAllFiles()) {
            if (f.size <= 0L) continue
            val cat = classifyFileType(f.name)
            sizes[cat] = (sizes[cat] ?: 0L) + f.size
            counts[cat] = (counts[cat] ?: 0L) + 1L
            total += f.size
        }
        val denom = total.coerceAtLeast(1L).toFloat()
        return sizes.entries
            .map { (cat, sz) ->
                CategoryBreakdown(
                    name = cat,
                    size = sz,
                    fileCount = counts[cat] ?: 0L,
                    percent = (sz.toFloat() / denom) * 100f,
                )
            }
            .sortedByDescending { it.size }
    }
}

object StorageScanner {
    suspend fun scan(
        rootDir: File,
        onProgress: (ScanProgress) -> Unit,
    ): ScanResult = withContext(Dispatchers.IO) {
        val start = System.currentTimeMillis()
        val rootNode = DirNode(
            name = "Almacenamiento interno",
            path = rootDir.absolutePath,
            parent = null,
            lastModified = rootDir.lastModified(),
        )

        var scannedBytes = 0L
        var scannedFiles = 0L
        var scannedDirs = 0L
        var lastEmit = 0L

        suspend fun walk(dir: File, node: DirNode) {
            coroutineContext.ensureActive()
            val children = dir.listFiles() ?: return
            scannedDirs++

            val now = System.currentTimeMillis()
            if (now - lastEmit >= 120L) {
                lastEmit = now
                onProgress(ScanProgress(scannedBytes, scannedFiles, scannedDirs, dir.absolutePath))
            }

            for (child in children) {
                coroutineContext.ensureActive()
                // Skip symlinks to avoid double counting
                val isSymlink = try {
                    child.canonicalPath != child.absolutePath &&
                        child.parentFile?.canonicalPath?.let { p ->
                            File(p, child.name).canonicalPath != File(p, child.name).absolutePath
                        } == true
                } catch (_: Exception) {
                    false
                }
                if (isSymlink) continue

                if (child.isDirectory) {
                    val sub = DirNode(
                        name = child.name,
                        path = child.absolutePath,
                        parent = node,
                        lastModified = child.lastModified(),
                    )
                    node.subdirs.add(sub)
                    walk(child, sub)
                } else if (child.isFile) {
                    val sz = child.length().coerceAtLeast(0L)
                    node.files.add(
                        FileEntry(
                            name = child.name,
                            path = child.absolutePath,
                            dirPath = node.path,
                            size = sz,
                            lastModified = child.lastModified(),
                        )
                    )
                    scannedBytes += sz
                    scannedFiles++
                }
            }
        }

        walk(rootDir, rootNode)

        val index = HashMap<String, DirNode>(scannedDirs.toInt() + 16)
        fun aggregate(n: DirNode) {
            var sz = 0L
            var fCnt = 0L
            var dCnt = 0L
            for (f in n.files) {
                sz += f.size
                fCnt++
            }
            for (sub in n.subdirs) {
                aggregate(sub)
                sz += sub.totalSize
                fCnt += sub.fileCount
                dCnt += 1L + sub.dirCount
            }
            n.totalSize = sz
            n.fileCount = fCnt
            n.dirCount = dCnt
            n.subdirs.sortByDescending { it.totalSize }
            n.files.sortByDescending { it.size }
            index[n.path] = n
        }
        aggregate(rootNode)

        ScanResult(
            root = rootNode,
            index = index,
            elapsedMs = System.currentTimeMillis() - start,
        )
    }

    suspend fun deletePaths(paths: Collection<String>): Pair<Int, Long> = withContext(Dispatchers.IO) {
        var deleted = 0
        var freed = 0L
        for (p in paths) {
            val f = File(p)
            if (!f.exists()) continue
            val sz = if (f.isFile) f.length() else f.walkTopDown().filter { it.isFile }.sumOf { it.length() }
            if (f.deleteRecursively()) {
                deleted++
                freed += sz
            }
        }
        deleted to freed
    }
}
