package com.cris7ianback.weight.core

import android.content.Context
import org.json.JSONObject

object SnapshotStore {
    private const val PREFS_NAME = "weight_snapshots"
    private const val KEY_FOLDERS = "last_folders_json"
    private const val MIN_BYTES = 5L * 1024 * 1024 // 5 MB

    fun loadPrevious(context: Context): Map<String, Long> {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_FOLDERS, null) ?: return emptyMap()
        return try {
            val obj = JSONObject(raw)
            val map = HashMap<String, Long>(obj.length())
            val keys = obj.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                map[k] = obj.optLong(k, 0L)
            }
            map
        } catch (_: Exception) {
            emptyMap()
        }
    }

    fun saveSnapshot(context: Context, scan: ScanResult) {
        val obj = JSONObject()
        for ((path, node) in scan.index) {
            if (node.totalSize >= MIN_BYTES) {
                obj.put(path, node.totalSize)
            }
        }
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_FOLDERS, obj.toString())
            .apply()
    }
}
