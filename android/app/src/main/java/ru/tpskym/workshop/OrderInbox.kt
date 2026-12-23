package ru.tpskym.workshop

import android.content.ContentValues
import android.database.DatabaseUtils
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject

// Independent of the mutable sales snapshot and of Android's active notifications.
// Never store credentials or customer information. Only the order card is kept.
internal class OrderInbox(context:Context):SQLiteOpenHelper(context,"order-inbox.db",null,1) {
    val revision=MutableStateFlow(0L)
    override fun onCreate(db:SQLiteDatabase) {
        db.execSQL("""CREATE TABLE notices (
            seq INTEGER PRIMARY KEY, account TEXT NOT NULL, token TEXT NOT NULL,
            seen INTEGER NOT NULL DEFAULT 0, sent INTEGER NOT NULL, payload TEXT NOT NULL, UNIQUE(account,token))""")
        db.execSQL("CREATE INDEX notices_date ON notices(account,seq)")
    }
    override fun onUpgrade(db:SQLiteDatabase,oldVersion:Int,newVersion:Int)=Unit

    fun publish(space:String,key:String,order:JSONObject,notify:()->Unit){
        val db=writableDatabase
        db.beginTransaction()
        try {
            val values=ContentValues().apply{
                put("account",space)
                put("token",key)
                put("sent",System.currentTimeMillis())
                put("payload",order.toString())
            }
            // Photo updates and re-delivery of the same order keep its original entry.
            db.insertWithOnConflict("notices",null,values,SQLiteDatabase.CONFLICT_IGNORE)
            val seen=DatabaseUtils.longForQuery(db,"SELECT seen FROM notices WHERE account=? AND token=?",arrayOf(space,key))
            if(seen==0L)notify()
            db.setTransactionSuccessful()
        } finally {db.endTransaction()}
        revision.update{it+1}
    }
    fun unread(space:String)=DatabaseUtils.longForQuery(readableDatabase,
        "SELECT COUNT(*) FROM notices WHERE account=? AND seen=0",arrayOf(space))
    fun markAllRead(space:String):Int {
        val values=ContentValues().apply{put("seen",1)}
        val count=writableDatabase.update("notices",values,"account=? AND seen=0",arrayOf(space))
        if(count>0)revision.update{it+1}
        return count
    }
    fun isRead(space:String,key:String)=DatabaseUtils.longForQuery(readableDatabase,
        "SELECT COUNT(*) FROM notices WHERE account=? AND token=? AND seen=1",arrayOf(space,key))>0L
    fun mark(space:String,key:String,read:Boolean):Boolean {
        val values=ContentValues().apply{put("seen",if(read)1 else 0)}
        if(writableDatabase.update("notices",values,"account=? AND token=?",arrayOf(space,key))==0)return false
        revision.update{it+1}
        return true
    }
    fun page(space:String,before:Long,filter:String="all"):String {
        val condition=when(filter){"unread"->" AND seen=0";"read"->" AND seen=1";else->""}
        val result=JSONArray()
        readableDatabase.rawQuery("SELECT seq,sent,payload,seen FROM notices WHERE account=? AND seq<?$condition ORDER BY seq DESC LIMIT 26",
            arrayOf(space,(if(before>0)before else Long.MAX_VALUE).toString())).use { rows->
            while(rows.moveToNext()){
                val order=JSONObject(rows.getString(2))
                result.put(order.put("read",rows.getInt(3)==1).put("sequence",rows.getLong(0)).put("sentAt",rows.getLong(1)))
            }
        }
        return result.toString()
    }
    fun find(space:String,key:String):String? {
        readableDatabase.rawQuery("SELECT payload,seen FROM notices WHERE account=? AND token=?",arrayOf(space,key)).use {
            return if(it.moveToFirst())JSONObject(it.getString(0)).put("read",it.getInt(1)==1).toString() else null
        }
    }
}
