package ru.tpskym.workshop

import org.junit.Test
import org.junit.Assert.*

class VersionsTest {
    @Test fun androidOnly() {
        for(tag in listOf("v3.0.0","android-v1.2.3-beta","android-v1.0.100","android-v1.2","android-v1.01.00","master"))
            assertNull(Versions.code(tag))
        assertEquals(10000L, Versions.code("android-v1.0.0"))
        assertTrue(Versions.code("android-v1.10.0")!! > Versions.code("android-v1.9.9")!!)
    }
}
