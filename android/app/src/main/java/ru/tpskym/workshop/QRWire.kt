package ru.tpskym.workshop

import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

internal class QRWire private constructor(val address:InetSocketAddress,private val key:SecretKeySpec) {
    private val hello=ByteArray(16).also{SecureRandom().nextBytes(it)}
    private val session=hello.joinToString(""){"%02X".format(it)}
    val comparison=session.take(12).chunked(4).joinToString("-")
    companion object {
        fun parse(qr:String):QRWire {
            require(qr.length in 60..100)
            val fields=qr.split('|')
            require(fields.size==4 && fields[0]=="workshop-pair-v1")
            val octets=fields[1].split('.')
            require(octets.size==4)
            val ip=InetAddress.getByAddress(octets.map{
                val n=it.toInt()
                require(n in 0..255 && it==n.toString())
                n.toByte()
            }.toByteArray())
            require(ip.isSiteLocalAddress)
            val port=fields[2].toInt()
            require(port in 1024..65535 && port.toString()==fields[2])
            val bytes=Base64.getDecoder().decode(fields[3])
            require(bytes.size==32 && Base64.getEncoder().encodeToString(bytes)==fields[3])
            return QRWire(InetSocketAddress(ip,port),SecretKeySpec(bytes,"AES"))
        }
    }
    private fun send(out:DataOutputStream,label:String,data:ByteArray){
        require(data.size in 1..65508)
        val c=Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE,key)
        c.updateAAD(label.toByteArray())
        val box=c.iv+c.doFinal(data)
        out.writeInt(box.size)
        out.write(box)
        out.flush()
    }
    private fun read(input:DataInputStream,label:String):String{
        val n=input.readInt()
        require(n in 29..65536)
        val box=ByteArray(n)
        input.readFully(box)
        val c=Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE,key,GCMParameterSpec(128,box,0,12))
        c.updateAAD(label.toByteArray())
        return c.doFinal(box,12,n-12).decodeToString(throwOnInvalidSequence=true)
    }
    fun greet(out:DataOutputStream)=send(out,"hello",hello)
    fun setup(input:DataInputStream)=read(input,"setup:$session")
    fun phone(out:DataOutputStream,json:String)=send(out,"phone:$session",json.toByteArray())
    fun accepted(input:DataInputStream)=read(input,"result:$session")=="OK"
}
