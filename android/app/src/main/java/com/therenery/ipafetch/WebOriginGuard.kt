package com.therenery.ipafetch

import java.net.URI
import java.util.Locale

object WebOriginGuard {
    fun isSameOrigin(pageUrl: String?, allowedUrl: String?): Boolean {
        val pageOrigin = parseOrigin(pageUrl) ?: return false
        val allowedOrigin = parseOrigin(allowedUrl) ?: return false
        return pageOrigin == allowedOrigin
    }

    fun toOriginRule(rawUrl: String?): String? {
        val origin = parseOrigin(rawUrl) ?: return null
        val isDefaultPort = (origin.scheme == "https" && origin.port == 443) ||
            (origin.scheme == "http" && origin.port == 80)
        return if (isDefaultPort) {
            "${origin.scheme}://${origin.host}"
        } else {
            "${origin.scheme}://${origin.host}:${origin.port}"
        }
    }

    private data class Origin(
        val scheme: String,
        val host: String,
        val port: Int
    )

    private fun parseOrigin(rawUrl: String?): Origin? {
        val trimmed = rawUrl?.trim().orEmpty()
        if (trimmed.isEmpty()) return null
        val uri = try {
            URI(trimmed)
        } catch (_: Exception) {
            return null
        }
        val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return null
        if (scheme != "http" && scheme != "https") return null
        val host = uri.host?.lowercase(Locale.ROOT)?.takeIf { it.isNotBlank() } ?: return null
        val port = if (uri.port == -1) {
            if (scheme == "https") 443 else 80
        } else {
            uri.port
        }
        return Origin(scheme = scheme, host = host, port = port)
    }
}
