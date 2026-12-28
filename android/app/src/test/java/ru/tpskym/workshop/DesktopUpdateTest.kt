package ru.tpskym.workshop

import org.junit.Assert.*
import org.junit.Test

class AndroidUpdateTest {
    @Test fun onlyNewerAndroidVersions(){
        for(v in listOf("2.0.0","99999.99.99"))
            assertEquals(v,AndroidUpdate.version(mapOf("androidVersion" to v)))
        for(v in listOf(BuildConfig.VERSION_NAME,"1.0.0","0.2.592","","v2.0.1","2.0","2.0.3.1","2.00.3","02.0.1",
            "2.0.03","-1.0.0","2.2.1234567","2.0.0-beta","2.0.1\n"," 2.0.1","2.0.５","2.0.1 https://example.invalid"))
            assertNull(AndroidUpdate.version(mapOf("androidVersion" to v)))
    }

    @Test fun oneFieldOnly(){
        assertFalse(AndroidUpdate.newer(null))
        assertNull(AndroidUpdate.version(emptyMap()))
        assertNull(AndroidUpdate.version(mapOf("desktopVersion" to "2.0.0")))
        assertNull(AndroidUpdate.version(mapOf("box" to "test")))
        for(field in listOf("box","title","body","url","summary","desktopVersion"))
            assertNull(AndroidUpdate.version(mapOf("androidVersion" to "2.0.0",field to "test")))
    }
}
