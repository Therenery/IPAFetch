package com.therenery.ipafetch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WebOriginGuardTest {

    @Test
    fun exactSameOriginIsAllowed() {
        assertTrue(
            WebOriginGuard.isSameOrigin(
                "https://therenery.github.io/IPAFetch/index.html?tab=discover",
                "https://therenery.github.io/IPAFetch/"
            )
        )
    }

    @Test
    fun defaultPortMatchesExplicitPort() {
        assertTrue(
            WebOriginGuard.isSameOrigin(
                "https://example.com:443/app",
                "https://example.com/"
            )
        )
        assertTrue(
            WebOriginGuard.isSameOrigin(
                "http://127.0.0.1/IPAFetch",
                "http://127.0.0.1:80/"
            )
        )
    }

    @Test
    fun schemeAndHostComparisonIsCaseInsensitive() {
        assertTrue(
            WebOriginGuard.isSameOrigin(
                "HTTPS://Therenery.GitHub.IO/IPAFetch/",
                "https://therenery.github.io/IPAFetch/"
            )
        )
    }

    @Test
    fun differentHostPortOrSchemeIsRejected() {
        assertFalse(
            WebOriginGuard.isSameOrigin(
                "https://evil.example.com/IPAFetch/",
                "https://therenery.github.io/IPAFetch/"
            )
        )
        assertFalse(
            WebOriginGuard.isSameOrigin(
                "https://therenery.github.io:8443/IPAFetch/",
                "https://therenery.github.io/IPAFetch/"
            )
        )
        assertFalse(
            WebOriginGuard.isSameOrigin(
                "http://therenery.github.io/IPAFetch/",
                "https://therenery.github.io/IPAFetch/"
            )
        )
    }

    @Test
    fun nullBlankAndNonHttpSchemesAreRejected() {
        assertFalse(WebOriginGuard.isSameOrigin(null, "https://therenery.github.io/IPAFetch/"))
        assertFalse(WebOriginGuard.isSameOrigin("", "https://therenery.github.io/IPAFetch/"))
        assertFalse(WebOriginGuard.isSameOrigin("file:///sdcard/evil.html", "https://therenery.github.io/IPAFetch/"))
        assertFalse(WebOriginGuard.isSameOrigin("javascript:alert(1)", "https://therenery.github.io/IPAFetch/"))
        assertFalse(WebOriginGuard.isSameOrigin("https://therenery.github.io/IPAFetch/", null))
    }

    @Test
    fun toOriginRuleFormatsDefaultAndCustomPorts() {
        assertEquals(
            "https://therenery.github.io",
            WebOriginGuard.toOriginRule("https://therenery.github.io/IPAFetch/")
        )
        assertEquals(
            "https://example.com",
            WebOriginGuard.toOriginRule("https://example.com:443/app")
        )
        assertEquals(
            "http://127.0.0.1:8080",
            WebOriginGuard.toOriginRule("http://127.0.0.1:8080/IPAFetch")
        )
        assertNull(WebOriginGuard.toOriginRule("file:///sdcard/evil.html"))
        assertNull(WebOriginGuard.toOriginRule(""))
    }
}
