package ru.tpskym.workshop

import android.app.Instrumentation
import android.content.ContentValues
import android.content.Intent
import android.provider.MediaStore
import android.view.accessibility.AccessibilityNodeInfo
import java.io.File
import org.json.JSONObject

/** Synthetic file sent through Android's content resolver on the test emulator. */
@android.annotation.SuppressLint("NewApi")
internal fun Instrumentation.checkCostShare(app:Workshop) {
    check(app.packageName.endsWith(".debug"))
    val keys=Keys(client=System.currentTimeMillis().toString(),ozon="test-only")
    val file=File(File(app.noBackupFilesDir,keys.space).apply{mkdirs()},"reports.json")
    file.writeText("""{"catalogueStamp":${System.currentTimeMillis()},"alertsSince":1,"orderSnapshots":[{"source":"ozon-fbs","updatedAt":"2099-01-01","rows":[]}]}""")
    runOnMainSync{app.keys=keys}
    val resolver=app.contentResolver
    val uri=checkNotNull(resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,ContentValues().apply{
        put(MediaStore.MediaColumns.DISPLAY_NAME,"workshop-costs-android-test.json")
        put(MediaStore.MediaColumns.MIME_TYPE,"application/json")
    }))
    fun write(data:String){resolver.openOutputStream(uri,"wt")!!.use{it.write(data.toByteArray())}}
    fun share(mime:String)=Intent(Intent.ACTION_SEND).setType(mime).setPackage(app.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        .putExtra(Intent.EXTRA_STREAM,uri)
    fun viewFile()=Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/json").setPackage(app.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
    fun click(text:String,verifyOnly:Boolean=false){
        fun find(node:AccessibilityNodeInfo):AccessibilityNodeInfo?{
            if(node.text?.toString()==text)return node
            for(i in 0 until node.childCount){
                val found=node.getChild(i)?.let{find(it)}
                if(found!=null)return found
            }
            return null
        }
        for(i in 0..70){
            Thread.sleep(150)
            val root=uiAutomation.rootInActiveWindow?:continue
            var node:AccessibilityNodeInfo?=find(root)
            if(node!=null&&verifyOnly)return
            while(node!=null){
                if(node.isClickable&&node.performAction(AccessibilityNodeInfo.ACTION_CLICK))return
                node=node.parent
            }
        }
        error("Missing element "+text)
    }
    try{
        write("""{"format":"workshop-costs-v1","items":[{"article":"ABC123","costKop":2425,"ozonSkus":[]}]}""")
        // The import entry point finishes immediately and hands the request to MainActivity.
        app.startActivity(share("application/json"))
        click("Отмена")
        val activity=checkNotNull(MainActivity.visible)
        Thread.sleep(500)
        check(!JSONObject(file.readText()).has("unitCosts"))
        app.startActivity(share("application/octet-stream"))
        Thread.sleep(1000)
        click("Загрузить")
        check(MainActivity.visible===activity)
        Thread.sleep(700)
        val items=JSONObject(file.readText()).getJSONObject("unitCosts").getJSONArray("items")
        check(items.getJSONObject(0).getInt("costKop")==2425)
        val revision=app.costRevision
        fun unchanged(){
            Thread.sleep(350)
            waitForIdleSync()
            check(app.costRequest==null&&app.costRevision==revision&&app.keys==keys)
            check(JSONObject(file.readText()).getJSONObject("unitCosts").getJSONArray("items").toString()==items.toString())
        }
        // Opening the exact same URI again is an intentional new action.
        app.startActivity(share("application/json"))
        click("Отмена")
        unchanged()
        app.startActivity(viewFile())
        click("Отмена")
        unchanged()

        write("""{"invalid":true}""")
        app.startActivity(share("text/plain"))
        click("Импорт не выполнен",verifyOnly=true)
        click("Закрыть")
        unchanged()
        // Previous releases registered MainActivity for SEND and VIEW. Replay both
        // old explicit components as well as a history launch of the new entry point.
        runOnMainSync{checkNotNull(MainActivity.visible).finish()}
        waitForIdleSync()
        Thread.sleep(450)
        app.startActivity(Intent(app,MainActivity::class.java).setAction("workshop.consumeImport")
            .putExtra("ticket","obsolete").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        Thread.sleep(800)
        unchanged()
        runOnMainSync{checkNotNull(MainActivity.visible).finish()}
        Thread.sleep(450)
        for(intent in listOf(share("application/json"),viewFile())){
            app.startActivity(Intent(intent).setClass(app,MainActivity::class.java))
            Thread.sleep(800)
            check(MainActivity.visible!=null)
            unchanged()
            app.startActivity(Intent(intent).addFlags(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY))
            Thread.sleep(800)
            unchanged()
        }
        check(JSONObject(file.readText()).getJSONObject("unitCosts").getJSONArray("items").toString()==items.toString())
        val fake=JSONObject().put("space",keys.space).put("account","fake-account")
            .put("app","1:123456:android:abc123").put("sender","123456").put("project","mock-project")
            .put("api","fake-client").put("token","test-address").put("key","test-secret")
        val setup=PairingFiles.intent(app,true,fake)
        val clientUri=checkNotNull(sharedCosts(setup).uri)
        check(setup.flags==Intent.FLAG_GRANT_READ_URI_PERMISSION)
        check(clientUri.lastPathSegment=="google-services.json")
        val client=resolver.openInputStream(clientUri)!!.use(::readCostText)
        check(MacLink.projectName(app,client)=="mock-project")
        check(listOf("test-address","test-secret","fake-account",keys.space).none{it in client})
        check(runCatching{MacLink.projectName(app,client.replace(app.packageName,"wrong.package"))}.isFailure)
        check(runCatching{MacLink.projectName(app,client.dropLast(1)+""", "private_key":"fake"}""")}.isFailure)
        write(client)
        app.startActivity(share("application/octet-stream"))
        click("Отмена")
        Thread.sleep(400)
        check(MacLink.config==null)
        val view=viewFile()
        check(sharedCosts(view).uri==uri)
        app.startActivity(view)
        click("Отмена")
        val phone=PairingFiles.intent(app,false,fake)
        val reply=checkNotNull(sharedCosts(phone).uri)
        check(reply.lastPathSegment=="workshop-phone.json")
        check(resolver.getType(reply)=="application/json")
        check(runCatching{resolver.openInputStream(clientUri)!!.close()}.isFailure)
        val data=resolver.openInputStream(reply)!!.use(::readCostText)
        check(data==MacLink.export(fake)&&"fake-client" !in data)
        check(runCatching{resolver.openOutputStream(reply)!!.close()}.isFailure)
        PairingFiles.clear()
        check(runCatching{resolver.openInputStream(reply)!!.close()}.isFailure)
        write(data)
        app.startActivity(share("application/json"))
        click("Закрыть")
        check(MacLink.config==null && JSONObject(file.readText()).getJSONObject("unitCosts").getJSONArray("items").toString()==items.toString())
        // An optional synthetic fixture from the real web exporter, never a live account.
        val vector=File(app.cacheDir,"setup-fixture.json")
        if(vector.exists()){
            val fixture=JSONObject(vector.readText())
            vector.delete()
            val json=fixture.getJSONObject("file")
            val code=fixture.getString("code")
            val fresh=JSONObject(json.toString().replace("workshop-setup-v1","workshop-reply-v1"))
            check(runCatching{PhoneSetup.open(app,fresh,code)}.isFailure)
            check(runCatching{PhoneSetup.open(app,json,code.map{if(it=='0')'1' else '0'}.joinToString(""))}.isFailure)
            val parsed=PhoneSetup.open(app,json,code)
            check(parsed.valid() && parsed.project=="demo-test" && parsed.keys==Keys("demo-WB","42","demo-Ozon","demo-ads","demo-secret"))
            val answer=parsed.reply(fake)
            val store=app.vault
            val old=store.readData("keys.enc")
            val legacy=store.readData("mac.enc")
            try{
                store.writeData("keys.enc",keys.encode().toString())
                store.writeData("mac.enc",fake.toString())
                check(store.readPhone()?.getString("token")=="test-address")
                store.write(parsed.keys,fake)
                check(store.read()==parsed.keys && store.readPhone()?.getString("token")=="test-address")
                store.write(parsed.keys,null)
                check(store.readPhone()==null && store.read()==parsed.keys)
            }finally{
                if(old!=null)store.writeData("keys.enc",old) else android.util.AtomicFile(File(app.noBackupFilesDir,"keys.enc")).delete()
                if(legacy!=null)store.writeData("mac.enc",legacy) else android.util.AtomicFile(File(app.noBackupFilesDir,"mac.enc")).delete()
            }
            check(!answer.contains("test-address")&&!answer.contains("test-secret"))
            File(app.cacheDir,"reply-fixture.json").writeText(answer)
            runOnMainSync{app.keys=Keys()}
            write(json.toString())
            app.startActivity(share("application/json"))
            click("Отмена")
            Thread.sleep(400)
            check(!app.keys.ready && MacLink.config==null)
        }
    }finally{resolver.delete(uri,null,null)}
}
