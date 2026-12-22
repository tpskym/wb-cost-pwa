package ru.tpskym.workshop

import org.junit.Assert.*
import org.junit.Test
import java.nio.charset.CharacterCodingException

class CostFileTest {
    @Test fun boundedUtf8(){
        val text="""{"format":"workshop-costs-v1","items":[{"article":"Яблоко","costKop":100}]}"""
        assertEquals(text,readCostText(text.byteInputStream()))
        assertEquals(900000,readCostText(ByteArray(900000).inputStream()).length)
        assertThrows(IllegalArgumentException::class.java){readCostText(ByteArray(900001).inputStream())}
        assertThrows(CharacterCodingException::class.java){readCostText(byteArrayOf(-1).inputStream())}
    }
}
