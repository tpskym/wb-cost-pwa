package ru.tpskym.workshop

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.SecureFlagPolicy
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import kotlinx.coroutines.*
import org.json.JSONObject
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.Socket

@Composable
internal fun QRPair(activity:MainActivity,app:Workshop) {
    val scope=rememberCoroutineScope()
    var permission by remember{mutableStateOf<CompletableDeferred<Boolean>?>(null)}
    val requestPermission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){granted->
        permission?.complete(granted)
        permission=null
    }
    var scanner by remember{mutableStateOf(false)}
    var note by remember{mutableStateOf("")}
    var compare by remember{mutableStateOf("")}
    var consent by remember{mutableStateOf<CompletableDeferred<Unit>?>(null)}
    var job by remember{mutableStateOf<Job?>(null)}
    var busy by remember{mutableStateOf(false)}
    var active by remember{mutableStateOf<Socket?>(null)}
    DisposableEffect(Unit){onDispose{active?.close()}}
    fun close() {
        job?.cancel()
        active?.close()
        note=""
        compare=""
        consent=null
    }
    fun begin(wire:QRWire) {
        val original=app.keys
        job=scope.launch {
            val socket=Socket()
            active=socket
            var saved=false
            var failure="Проверьте Wi-Fi на обоих устройствах и запустите новое подключение на Mac."
            val timer=launch {delay(300000);socket.close();consent?.cancel()}
            try {
                note="Сверьте код на Mac и подтвердите подключение только при совпадении."
                compare=wire.comparison
                val raw=withContext(Dispatchers.IO){
                    socket.connect(wire.address,6000)
                    socket.soTimeout=300000
                    wire.greet(DataOutputStream(socket.getOutputStream()))
                    wire.setup(DataInputStream(socket.getInputStream()))
                }
                val setup=JSONObject(raw)
                val created=setup.getLong("created")
                fun valid()=System.currentTimeMillis()-created in -60000L..300000L && !socket.isClosed
                require(valid())
                val firebase=setup.getJSONObject("firebase").toString()
                val project=MacLink.projectName(app,firebase)
                val keys=Keys.parse(setup.getJSONObject("credentials").toString())
                require(keys.wb.isNotEmpty() || keys.client.isNotEmpty())
                val services=listOfNotNull("WB".takeIf{keys.wb.isNotBlank()},"Ozon Seller".takeIf{keys.client.isNotBlank()},
                    "Ozon Performance".takeIf{keys.adsId.isNotBlank()}).joinToString(" · ")
                val approved=CompletableDeferred<Unit>()
                consent=approved
                note="$services\nFirebase · $project\n\n"+
                    (if(original.ready)"Заменить текущие доступы" else "Сохранить доступы")+
                    " и передать этому Mac адрес телефона для уведомлений? Подтвердите только при совпадении кода."
                approved.await()
                consent=null
                check(valid() && app.keys==original && MacLink.config==null && app.costRequest==null)
                compare=""
                if(android.os.Build.VERSION.SDK_INT>=33 && !OrderNotice.enabled(activity)){
                    note="Разрешите уведомления для проверки доставки."
                    val answer=CompletableDeferred<Boolean>()
                    permission=answer
                    requestPermission.launch(android.Manifest.permission.POST_NOTIFICATIONS)
                    withTimeout(60000){answer.await()}
                    app.getSharedPreferences("alerts",0).edit().putBoolean("asked",true).apply()
                }
                check(valid() && app.keys==original && MacLink.config==null && app.costRequest==null)
                busy=true
                note="Регистрируем уведомления…"
                failure="Проверьте Google Play и интернет. Запустите новое подключение на Mac."
                val registered=CompletableDeferred<Unit>()
                withTimeout(45000){
                    val pending=coroutineContext.job
                    MacLink.connect(app,firebase,qrKeys=keys,qrActive={
                        pending.isActive && valid() && app.costRequest==null
                    }) {
                        if(MacLink.config!=null && app.keys==keys)registered.complete(Unit)
                        else registered.completeExceptionally(IllegalStateException())
                    }
                    registered.await()
                }
                saved=true
                val phone=MacLink.export(checkNotNull(MacLink.config))
                note="Ждём подтверждения от Mac…"
                check(withContext(Dispatchers.IO){
                    socket.soTimeout=20000
                    wire.phone(DataOutputStream(socket.getOutputStream()),phone)
                    wire.accepted(DataInputStream(socket.getInputStream()))
                })
                note=if(OrderNotice.enabled(activity))"Mac подтвердил подключение. Проверьте тестовое уведомление."
                else "Телефон подключён. Разрешите уведомления в настройках Android и нажмите «Тест» на Mac."
            } catch(_:Exception) {
                if(isActive)note=if(saved)"Доступы сохранены, но Mac не подтвердил подключение. Проверьте список телефонов на Mac. Если телефона нет, передайте файл телефона из настроек сервера на Mac по защищённому каналу." else failure
            } finally {
                timer.cancel()
                socket.close()
                permission=null
                active=null
                busy=false
                compare=""
                consent=null
                job=null
            }
        }
    }
    if(MacLink.config==null) {
        Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
            Button(enabled=!scanner && job==null && note.isEmpty(),onClick={
                scanner=true
                runCatching{
                    val options=GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
                    GmsBarcodeScanning.getClient(activity,options).startScan().addOnCompleteListener{result->
                        scanner=false
                        if(!scope.isActive || result.isCanceled || MacLink.config!=null)return@addOnCompleteListener
                        val wire=if(result.isSuccessful)runCatching{QRWire.parse(result.result.rawValue.orEmpty())}.getOrNull() else null
                        if(wire!=null)begin(wire)
                        else note=if(result.isSuccessful)"Нужен QR-код подключения из настроек сервера на Mac."
                            else "Сканер недоступен. Проверьте интернет и сервисы Google Play или подключитесь через файл."
                    }
                }.onFailure{scanner=false;note="Не удалось запустить сканер. Используйте файл подключения."}
            },modifier=Modifier.fillMaxWidth().heightIn(min=50.dp)){Text("Подключиться к Mac по QR-коду")}
            Text("Подключите устройства к одной сети Wi-Fi. Откройте QR-код в настройках сервера на Mac.",style=MaterialTheme.typography.bodyMedium)
        }
    }
    if(note.isNotEmpty())AlertDialog(properties=DialogProperties(securePolicy=SecureFlagPolicy.SecureOn),
        onDismissRequest={if(!busy)close()},title={Text("Подключение к Mac")},
        text={Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(12.dp)){
            if(compare.isNotEmpty())Text(compare,style=MaterialTheme.typography.titleLarge)
            Text(note)
            if(job!=null && consent==null)LinearProgressIndicator(Modifier.fillMaxWidth())
        }},
        confirmButton={
            val approval=consent
            if(approval!=null)Button(onClick={approval.complete(Unit)}){Text("Подключить")}
            else if(job==null)Button(onClick={close()}){Text("Закрыть")}
        },dismissButton={if(job!=null&&!busy)TextButton(onClick={close()}){Text("Отмена")}})
}
