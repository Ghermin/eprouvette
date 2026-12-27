package fr.ghermin.eprouvette

import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.MediaStore
import android.provider.Settings
import android.util.Base64
import android.webkit.JavascriptInterface
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.FileProvider
import java.io.File

/** Ce que la page peut demander à l'appli (window.AndroidBridge, voir js/native.js). */
class Bridge(private val activity: MainActivity) {

    @JavascriptInterface
    fun version(): String =
        try {
            activity.packageManager.getPackageInfo(activity.packageName, 0).versionName ?: "?"
        } catch (e: Exception) {
            "?"
        }

    @JavascriptInterface
    fun versionCode(): Int =
        try {
            activity.packageManager.getPackageInfo(activity.packageName, 0).longVersionCode.toInt()
        } catch (e: Exception) {
            0
        }

    @JavascriptInterface
    fun keepAwake(on: Boolean) {
        activity.runOnUiThread { activity.keepAwake(on) }
    }

    @JavascriptInterface
    fun startTimer(slot: Int, text: String, seconds: Int): String {
        if (slot !in 1..TimerReceiver.MAX_SLOT || seconds <= 0 || seconds > 3600) return "error"
        TimerReceiver.schedule(activity, slot, text.take(120), seconds)
        if (!NotificationManagerCompat.from(activity).areNotificationsEnabled()) {
            activity.runOnUiThread { activity.requestNotificationPermission() }
            return "permission"
        }
        return "scheduled"
    }

    @JavascriptInterface
    fun cancelTimer(slot: Int) {
        if (slot in 1..TimerReceiver.MAX_SLOT) TimerReceiver.cancel(activity, slot)
    }

    @JavascriptInterface
    fun canInstallPackages(): Boolean = activity.packageManager.canRequestPackageInstalls()

    @JavascriptInterface
    fun requestInstallPermission() {
        val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.packageName))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            activity.startActivity(intent)
        } catch (e: Exception) {
            // réglages indisponibles sur cet appareil
        }
    }

    @JavascriptInterface
    fun installApk(base64: String): String {
        if (!activity.packageManager.canRequestPackageInstalls()) return "permission"
        val bytes = decode(base64) ?: return "error"
        val dir = File(activity.cacheDir, "updates").apply { mkdirs() }
        val file = File(dir, "eprouvette.apk")
        return try {
            file.writeBytes(bytes)
            if (!sameAppAndKey(file)) {
                file.delete()
                return "error"
            }
            val uri = FileProvider.getUriForFile(activity, activity.packageName + ".files", file)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            activity.startActivity(intent)
            "ok"
        } catch (e: Exception) {
            "error"
        }
    }

    @JavascriptInterface
    fun saveFile(fileName: String, mime: String, base64: String): String {
        val bytes = decode(base64) ?: return "error"
        val resolver = activity.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, safeName(fileName))
            put(MediaStore.Downloads.MIME_TYPE, mime)
            put(MediaStore.Downloads.IS_PENDING, 1)
        }
        val collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
        val item = resolver.insert(collection, values) ?: return "error"
        return try {
            val out = resolver.openOutputStream(item) ?: throw IllegalStateException("no stream")
            out.use { it.write(bytes) }
            values.clear()
            values.put(MediaStore.Downloads.IS_PENDING, 0)
            resolver.update(item, values, null, null)
            "ok"
        } catch (e: Exception) {
            resolver.delete(item, null, null)
            "error"
        }
    }

    /** L'APK reçu de la page doit être cette appli, signée avec la même clé : jamais une autre appli. */
    private fun sameAppAndKey(apk: File): Boolean =
        try {
            val pm = activity.packageManager
            val flags = PackageManager.GET_SIGNING_CERTIFICATES
            val archive = pm.getPackageArchiveInfo(apk.path, flags)
            val installed = pm.getPackageInfo(activity.packageName, flags)
            val theirs = archive?.signingInfo?.apkContentsSigners?.map { it.toCharsString() }?.toSet()
            val ours = installed.signingInfo?.apkContentsSigners?.map { it.toCharsString() }?.toSet()
            archive != null && archive.packageName == activity.packageName && !theirs.isNullOrEmpty() && theirs == ours
        } catch (e: Exception) {
            false
        }

    private fun decode(base64: String): ByteArray? =
        try {
            Base64.decode(base64, Base64.DEFAULT)
        } catch (e: IllegalArgumentException) {
            null
        }

    private fun safeName(fileName: String): String =
        // Sans « / » ni point en tête : le nom reste un fichier du dossier (jamais « .. »).
        fileName.replace(Regex("[^A-Za-z0-9._-]"), "_").trimStart('.').ifBlank { "fichier" }
}
