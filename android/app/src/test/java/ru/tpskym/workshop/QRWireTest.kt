package ru.tpskym.workshop

import org.junit.Assert.*
import org.junit.Test
import java.io.*
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

class QRWireTest {
    private val key=ByteArray(32){it.toByte()}
    private val code="workshop-pair-v1|192.168.10.11|55555|"+Base64.getEncoder().encodeToString(key)
    @Test fun onlyLocalPrivateIPv4(){
        for(ip in listOf("10.0.0.1","172.16.0.1","172.31.0.1","192.168.0.1"))
            assertEquals(ip,QRWire.parse(code.replace("192.168.10.11",ip)).address.address.hostAddress)
        for(ip in listOf("8.8.8.8","127.0.0.1","169.254.1.1","localhost","172.32.0.1","10.0.0.256","10.0.0.01"))
            assertTrue(runCatching{QRWire.parse(code.replace("192.168.10.11",ip))}.isFailure)
        for(bad in listOf(code.dropLast(1),code+"|x",code.replace("55555","500000"),code.replace("55555","80"),code.replace("v1","v2")))
            assertTrue(runCatching{QRWire.parse(bad)}.isFailure)
    }
    private fun frame(send:(DataOutputStream)->Unit):ByteArray{
        val dest=ByteArrayOutputStream()
        send(DataOutputStream(dest))
        return dest.toByteArray()
    }
    private fun open(box:ByteArray,label:String):ByteArray{
        val c=Cipher.getInstance("AES/GCM/NoPadding")
        assertEquals(box.size-4,DataInputStream(box.inputStream()).readInt())
        c.init(Cipher.DECRYPT_MODE,SecretKeySpec(key,"AES"),GCMParameterSpec(128,box,4,12))
        c.updateAAD(label.toByteArray())
        return c.doFinal(box,16,box.size-16)
    }
    private fun seal(text:String,label:String)=frame{
        val c=Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE,SecretKeySpec(key,"AES"))
        c.updateAAD(label.toByteArray())
        val box=c.iv+c.doFinal(text.toByteArray())
        it.writeInt(box.size)
        it.write(box)
    }
    @Test fun roundTrip(){
        val w=QRWire.parse(code)
        val hello=open(frame(w::greet),"hello")
        assertEquals(16,hello.size)
        val session=hello.joinToString(""){"%02X".format(it)}
        assertEquals(session.take(12).chunked(4).joinToString("-"),w.comparison)
        fun input(bytes:ByteArray)=DataInputStream(bytes.inputStream())
        val setup=seal("пример","setup:$session")
        assertEquals("пример",w.setup(input(setup)))
        assertTrue(runCatching{QRWire.parse(code).setup(input(setup))}.isFailure)
        assertTrue(runCatching{w.accepted(input(setup))}.isFailure)
        setup[19]=(setup[19]+1).toByte()
        assertTrue(runCatching{w.setup(input(setup))}.isFailure)
        assertEquals("готов",open(frame{w.phone(it,"готов")},"phone:$session").decodeToString())
        assertTrue(w.accepted(input(seal("OK","result:$session"))))
        assertFalse(w.accepted(input(seal("ERROR","result:$session"))))
    }
    @Test fun boundedFrame(){
        val w=QRWire.parse(code)
        for(n in listOf(-1,0,28,65537,Int.MAX_VALUE))assertTrue(runCatching{
            w.setup(DataInputStream(frame{it.writeInt(n)}.inputStream()))
        }.exceptionOrNull() is IllegalArgumentException)
    }
}
