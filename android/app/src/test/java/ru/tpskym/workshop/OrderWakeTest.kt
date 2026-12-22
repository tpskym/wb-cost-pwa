package ru.tpskym.workshop

import org.junit.Assert.*
import org.junit.Test

class OrderWakeTest {
    @Test fun noDoubleRunOnNetworkReturn(){
        val now=1_800_000_000_000L
        assertTrue(backupDue(0,now))
        assertTrue(backupDue(now-checkInterval,now))
        assertFalse(backupDue(now-checkInterval+1,now))
        assertFalse(backupDue(now,now))
        assertTrue(backupDue(now+20000L,now))
    }
}
