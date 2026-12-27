package ru.tpskym.workshop

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import android.util.Base64
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal data class Keys(val wb:String="", val client:String="", val ozon:String="",
                         val adsId:String="", val adsSecret:String="") {
    val ready get() = wb.isNotEmpty() || client.isNotEmpty() || adsId.isNotEmpty()
    val wbId by lazy {
        if(wb.isEmpty()) "" else runCatching {
            val part = Base64.decode(wb.split('.')[1], Base64.URL_SAFE or Base64.NO_WRAP)
            JSONObject(String(part)).getString("sid").also { require(it.isNotBlank()) }
        }.getOrElse { digest(wb) }
    }
    val space by lazy { digest(listOf(wbId,client,adsId).joinToString("\u0000")) }
    fun encode() = JSONObject().put("wbToken",wb).put("ozonClient",client).put("ozonKey",ozon)
        .put("ozonPerformance",JSONObject().put("id",adsId).put("secret",adsSecret))
    // Only account IDs and non-secret placeholders enter the local reporting engine.
    fun publicConfig() = JSONObject().apply {
        put("wbToken",if(wb.isEmpty()) "" else "workshop." + Base64.encodeToString(
            JSONObject().put("sid",wbId).toString().toByteArray(),Base64.NO_WRAP)+".local")
        put("ozonClient",client)
        put("ozonKey",if(client.isEmpty()) "" else "android-ozon-local-key")
        put("adsId",adsId.ifEmpty{client})
        put("scope",space)
    }
    companion object {
        private fun digest(text:String) = MessageDigest.getInstance("SHA-256").digest(text.toByteArray())
            .joinToString("") { "%02x".format(it) }
        fun parse(text:String, old:Keys=Keys(), saved:Boolean=false):Keys {
            require(text.length in 2..50000)
            val input=text.trim().removePrefix("\uFEFF")
            android.util.JsonReader(java.io.StringReader(input)).use {
                it.isLenient=false
                require(it.peek()==android.util.JsonToken.BEGIN_OBJECT)
                it.skipValue()
                require(it.peek()==android.util.JsonToken.END_DOCUMENT)
            }
            val obj=JSONObject(input)
            if (!saved) require(obj.opt("type")=="workshop-api-credentials" && obj.opt("version")==1)
            fun field(o:JSONObject,k:String,limit:Int=20000):String {
                val value=(o.get(k) as String).trim()
                require(value.length<=limit && value.none { it.isWhitespace() || it.isISOControl() })
                return value
            }
            val wb=field(obj,"wbToken")
            val client=field(obj,"ozonClient")
            val ozon=field(obj,"ozonKey")
            require(client.isEmpty()==ozon.isEmpty() && client.all{it in '0'..'9'})
            val ads=if(obj.has("ozonPerformance")) obj.getJSONObject("ozonPerformance") else null
            val id=ads?.let{field(it,"id",2048)}.orEmpty()
            val secret=ads?.let{field(it,"secret",2048)}.orEmpty()
            if(ads!=null && !saved) require(id.isNotEmpty() && secret.isNotEmpty())
            require(wb.isNotEmpty() || client.isNotEmpty() || id.isNotEmpty())
            val incoming=Keys(wb,client,ozon,id,secret)
            fun changed(a:String,b:String)=a.isNotEmpty() && b.isNotEmpty() && a!=b
            if (changed(incoming.wbId,old.wbId) || changed(client,old.client) || changed(id,old.adsId)) return incoming
            return Keys(wb.ifEmpty{old.wb},client.ifEmpty{old.client},ozon.ifEmpty{old.ozon},
                id.ifEmpty{old.adsId},secret.ifEmpty{old.adsSecret})
        }
    }
}

internal fun AtomicFile.replace(bytes:ByteArray) {
    val stream=startWrite()
    try { stream.write(bytes); finishWrite(stream) }
    catch (e:Exception) { failWrite(stream); throw e }
}

internal class Vault(context:Context) {
    private val directory=context.noBackupFilesDir
    private val alias="workshop.storage.v1"
    private fun key():SecretKey {
        val ks=KeyStore.getInstance("AndroidKeyStore").apply {load(null)}
        (ks.getKey(alias,null) as? SecretKey)?.let{return it}
        return KeyGenerator.getInstance("AES","AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build())
        }.generateKey()
    }
    fun read():Keys = readData("keys.enc")?.let{
        val value=JSONObject(it)
        value.remove("phone")
        Keys.parse(value.toString(),saved=true)
    } ?: Keys()
    fun readPhone():JSONObject?{
        val value=readData("keys.enc")?.let{JSONObject(it)}
        if(value?.has("phone")==true)return value.optJSONObject("phone")
        return readData("mac.enc")?.let{JSONObject(it)}
    }
    fun readData(name:String):String? {
        val file=AtomicFile(File(directory,name))
        if(!file.baseFile.exists()) return null
        val data=file.readFully()
        val c=Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,data.copyOfRange(0,12)))
        return String(c.doFinal(data,12,data.size-12))
    }
    // Commit accounts and registration in one encrypted AtomicFile, including explicit disconnects.
    fun write(keys:Keys,phone:JSONObject?){
        writeData("keys.enc",keys.encode().put("phone",phone?:JSONObject.NULL).toString())
        runCatching{AtomicFile(File(directory,"mac.enc")).delete()}
    }
    fun writeData(name:String,value:String) {
        val file=AtomicFile(File(directory,name))
        val c=Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE,key())
        require(c.iv.size==12)
        file.replace(c.iv+c.doFinal(value.toByteArray()))
    }
}
