package com.therenery.ipafetch

import android.app.AlertDialog
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.text.InputType
import android.util.TypedValue
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import java.util.Locale

object MainSettingsStore {
    const val PREFS_NAME = "ipafetch_prefs"
    const val KEY_SERVER_URL = "server_url"
    const val KEY_TARGET_PACKAGE = "target_package"
    const val DEFAULT_SERVER_URL = "https://therenery.github.io/IPAFetch/"
    const val DEFAULT_IDROID_PACKAGE = "dev.idroid.panel"

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun getServerUrl(context: Context): String =
        prefs(context).getString(KEY_SERVER_URL, null)?.trim()?.ifEmpty { null } ?: DEFAULT_SERVER_URL

    fun getConfiguredTargetPackageName(context: Context): String =
        prefs(context).getString(KEY_TARGET_PACKAGE, null)?.trim().orEmpty()

    fun isPackageInstalled(context: Context, packageName: String): Boolean {
        return try {
            val pm = context.packageManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0L))
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(packageName, 0)
            }
            true
        } catch (_: PackageManager.NameNotFoundException) {
            false
        } catch (_: Exception) {
            false
        }
    }

    fun getTargetPackageName(context: Context): String {
        val configured = getConfiguredTargetPackageName(context)
        if (configured.isNotEmpty()) {
            return configured
        }
        return if (isPackageInstalled(context, DEFAULT_IDROID_PACKAGE)) {
            DEFAULT_IDROID_PACKAGE
        } else {
            ""
        }
    }

    fun save(context: Context, serverUrl: String, targetPackage: String) {
        prefs(context).edit()
            .putString(KEY_SERVER_URL, serverUrl)
            .putString(KEY_TARGET_PACKAGE, targetPackage)
            .apply()
    }

    fun showDialog(
        activity: AppCompatActivity,
        onLoadUrl: (String) -> Unit,
        showToast: (String) -> Unit
    ) {
        val densityDp = { value: Int ->
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value.toFloat(),
                activity.resources.displayMetrics
            ).toInt()
        }

        val container = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(densityDp(20), densityDp(12), densityDp(20), 0)
        }
        val urlInput = EditText(activity).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            isSingleLine = true
            hint = DEFAULT_SERVER_URL
            setText(getServerUrl(activity))
        }
        val pkgInput = EditText(activity).apply {
            inputType = InputType.TYPE_CLASS_TEXT
            isSingleLine = true
            hint = "留空则自动识别已安装的 iDroid，否则用系统选择"
            setText(getConfiguredTargetPackageName(activity))
        }
        val presetButton = TextView(activity).apply {
            text = "填入 iDroid 包名 dev.idroid.panel"
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setTextColor(Color.parseColor("#2563EB"))
            setPadding(0, densityDp(6), 0, densityDp(4))
            setOnClickListener {
                pkgInput.setText(DEFAULT_IDROID_PACKAGE)
                showToast("已填入 iDroid 包名")
            }
        }
        container.addView(TextView(activity).apply { text = "服务器地址"; setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f) })
        container.addView(urlInput)
        container.addView(TextView(activity).apply { text = "可选直达包名"; setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f); setPadding(0, densityDp(12), 0, 0) })
        container.addView(pkgInput)
        container.addView(presetButton)

        AlertDialog.Builder(activity)
            .setTitle("IPAFetch 设置")
            .setView(container)
            .setPositiveButton("保存并刷新") { _, _ ->
                val rawUrl = urlInput.text?.toString()?.trim().orEmpty()
                val resolvedUrl = if (rawUrl.isBlank()) DEFAULT_SERVER_URL else rawUrl.takeIf {
                    it.lowercase(Locale.ROOT).startsWith("http://") || it.lowercase(Locale.ROOT).startsWith("https://")
                }
                if (resolvedUrl == null) {
                    showToast("地址需以 http:// 或 https:// 开头")
                    return@setPositiveButton
                }
                save(activity, resolvedUrl, pkgInput.text?.toString()?.trim().orEmpty())
                onLoadUrl(resolvedUrl)
            }
            .setNeutralButton("恢复默认") { _, _ ->
                save(activity, DEFAULT_SERVER_URL, "")
                onLoadUrl(DEFAULT_SERVER_URL)
                showToast("已恢复默认地址")
            }
            .setNegativeButton("取消", null)
            .show()
    }
}
