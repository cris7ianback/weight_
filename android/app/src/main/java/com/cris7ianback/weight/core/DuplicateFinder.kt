package com.cris7ianback.weight.core

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.File
import java.io.RandomAccessFile
import java.security.MessageDigest
import kotlin.coroutines.coroutineContext

data class DuplicateGroup(
    val id: String,
    val size: Long,
    val wastedBytes: Long,
    val files: List<FileEntry>,
)

data class DuplicateScanResult(
    val totalGroups: Int,
    val totalExtraFiles: Int,
    val totalWastedBytes: Long,
    val elapsedMs: Long,
    val groups: List<DuplicateGroup>,
)

object DuplicateFinder {
    private const val PARTIAL_CHUNK = 8 * 1024

    private fun partialHash(path: String, size: Long): String? = try {
        val md = MessageDigest.getInstance("SHA-256")
        RandomAccessFile(File(path), "r").use { raf ->
            val buf = ByteArray(PARTIAL_CHUNK)
            val n1 = raf.read(buf)
            if (n1 > 0) md.update(buf, 0, n1)
            if (size > PARTIAL_CHUNK) {
                raf.seek((size - PARTIAL_CHUNK).coerceAtLeast(n1.toLong()))
                val n2 = raf.read(buf)
                if (n2 > 0) md.update(buf, 0, n2)
            }
        }
        md.digest().joinToString("") { "%02x".format(it) }
    } catch (_: Exception) {
        null
    }

    private fun fullHash(path: String): String? = try {
        val md = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(64 * 1024)
        File(path).inputStream().use { input ->
            while (true) {
                val n = input.read(buf)
                if (n <= 0) break
                md.update(buf, 0, n)
            }
        }
        md.digest().joinToString("") { "%02x".format(it) }
    } catch (_: Exception) {
        null
    }

    suspend fun find(scan: ScanResult, minSize: Long = 10L * 1024): DuplicateScanResult = withContext(Dispatchers.IO) {
        val start = System.currentTimeMillis()

        // Stage 1: exact size grouping (zero I/O)
        val bySize = scan.getAllFiles()
            .filter { it.size >= minSize }
            .groupBy { it.size }
            .values
            .filter { it.size > 1 }
            .flatten()

        // Stage 2: partial SHA-256 (first + last 8KB)
        val byPartial = HashMap<String, MutableList<FileEntry>>()
        for (f in bySize) {
            coroutineContext.ensureActive()
            val h = partialHash(f.path, f.size) ?: continue
            byPartial.getOrPut("${f.size}:$h") { mutableListOf() }.add(f)
        }
        val fullCandidates = byPartial.values.filter { it.size > 1 }.flatten()

        // Stage 3: full SHA-256
        val byFull = HashMap<String, MutableList<FileEntry>>()
        for (f in fullCandidates) {
            coroutineContext.ensureActive()
            val h = fullHash(f.path) ?: continue
            byFull.getOrPut(h) { mutableListOf() }.add(f)
        }

        var totalWasted = 0L
        var totalExtra = 0
        val groups = byFull.entries
            .filter { it.value.size > 1 }
            .map { (hash, list) ->
                val sorted = list.sortedWith(compareBy<FileEntry> { it.lastModified }.thenBy { it.path.length })
                val sz = sorted.first().size
                val wasted = sz * (sorted.size - 1)
                totalWasted += wasted
                totalExtra += sorted.size - 1
                DuplicateGroup(
                    id = hash.take(12),
                    size = sz,
                    wastedBytes = wasted,
                    files = sorted,
                )
            }
            .sortedByDescending { it.wastedBytes }

        DuplicateScanResult(
            totalGroups = groups.size,
            totalExtraFiles = totalExtra,
            totalWastedBytes = totalWasted,
            elapsedMs = System.currentTimeMillis() - start,
            groups = groups,
        )
    }
}
