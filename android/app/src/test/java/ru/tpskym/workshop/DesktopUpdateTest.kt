package ru.tpskym.workshop

import org.junit.Assert.*
import org.junit.Test

class DesktopUpdateTest {
    @Test fun strictDesktopVersion(){
        for(v in listOf("0.2.592","1.0.0","999999.999999.999999"))
            assertEquals(v,DesktopUpdate.version(mapOf("desktopVersion" to v)))
        for(v in listOf("","v0.2.592","0.2","0.2.592.1","0.02.592","01.2.3","1.2.03","-1.0.0",
            "1.2.1234567","0.2.592-beta","0.2.592\n"," 0.2.592","0.2.５９２","0.2.592 https://example.invalid"))
            assertNull(DesktopUpdate.version(mapOf("desktopVersion" to v)))
    }

    @Test fun oneFieldOnly(){
        assertNull(DesktopUpdate.version(emptyMap()))
        assertNull(DesktopUpdate.version(mapOf("box" to "test")))
        for(field in listOf("box","title","body","url","summary"))
            assertNull(DesktopUpdate.version(mapOf("desktopVersion" to "0.2.592",field to "test")))
    }
}
