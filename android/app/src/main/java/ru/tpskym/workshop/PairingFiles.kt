package ru.tpskym.workshop

import android.content.*
import android.database.MatrixCursor
import android.net.Uri
import android.os.*
import android.provider.OpenableColumns
import org.json.JSONArray
import org.json.JSONObject
import java.io.FileNotFoundException
import java.util.UUID

/** Short-lived, read-only sharing. No plaintext file in Downloads or cache. */
class PairingFiles:ContentProvider(){
    private class Ticket(val uri:Uri,val bytes:ByteArray,val until:Long)
    companion object {
        @Volatile private var current:Ticket?=null
        internal fun clear(){current=null}
        internal fun setup(packageName:String,o:JSONObject):String{
            val project=JSONObject().put("project_number",o.getString("sender")).put("project_id",o.getString("project"))
            val info=JSONObject().put("mobilesdk_app_id",o.getString("app"))
                .put("android_client_info",JSONObject().put("package_name",packageName))
            val client=JSONObject().put("client_info",info)
                .put("api_key",JSONArray().put(JSONObject().put("current_key",o.getString("api"))))
            return JSONObject().put("project_info",project).put("client",JSONArray().put(client))
                .put("configuration_version","1").toString()
        }
        internal fun intent(app:Workshop,setup:Boolean,o:JSONObject):Intent {
            val name=if(setup)"google-services.json" else "workshop-phone.json"
            val uri=Uri.Builder().scheme("content").authority(app.packageName+".pairing")
                .appendPath(UUID.randomUUID().toString()).appendPath(name).build()
            val bytes=(if(setup)PairingFiles.setup(app.packageName,o) else MacLink.response(o)).toByteArray()
            val ttl=600000L
            current=Ticket(uri,bytes,SystemClock.elapsedRealtime()+ttl)
            Handler(Looper.getMainLooper()).postDelayed({
                if(current?.uri==uri)clear()
                app.revokeUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION)
            },ttl)
            return Intent(Intent.ACTION_SEND).setType("application/json").putExtra(Intent.EXTRA_STREAM,uri)
                .apply{clipData=ClipData.newRawUri(name,uri)}.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        internal fun share(app:Workshop,setup:Boolean){
            val o=checkNotNull(MacLink.config)
            require(o.getString("space")==app.keys.space && (setup || !MacLink.stale))
            val target=intent(app,setup,o)
            checkNotNull(MainActivity.visible).startActivity(Intent.createChooser(target,"Отправить себе"))
        }
    }
    private fun ticket(uri:Uri)=current?.takeIf{it.uri==uri && SystemClock.elapsedRealtime()<it.until}
    override fun onCreate()=true
    override fun getType(uri:Uri)=if(ticket(uri)!=null)"application/json" else null
    override fun query(uri:Uri,projection:Array<out String>?,selection:String?,selectionArgs:Array<out String>?,sortOrder:String?):MatrixCursor?{
        val value=ticket(uri)?:return null
        val names=arrayOf(OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE)
        val columns=projection?.filter{it in names}?.toTypedArray()?:names
        return MatrixCursor(columns).apply{
            addRow(columns.map{if(it==OpenableColumns.SIZE)value.bytes.size.toLong() else uri.lastPathSegment})
        }
    }
    override fun openFile(uri:Uri,mode:String):ParcelFileDescriptor{
        val value=ticket(uri)?.takeIf{mode=="r"}?:throw FileNotFoundException()
        return openPipeHelper(uri,"application/json",null,value.bytes){fd,_,_,_,bytes->
            runCatching{ParcelFileDescriptor.AutoCloseOutputStream(fd).use{it.write(bytes)}}
        }
    }
    override fun insert(uri:Uri,values:ContentValues?):Uri?=null
    override fun delete(uri:Uri,selection:String?,selectionArgs:Array<out String>?)=0
    override fun update(uri:Uri,values:ContentValues?,selection:String?,selectionArgs:Array<out String>?)=0
}
