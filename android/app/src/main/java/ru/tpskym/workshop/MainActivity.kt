package ru.tpskym.workshop

import android.app.Application
import android.content.ClipboardManager
import android.content.Intent
import android.os.Bundle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView

class Workshop: Application() {
    internal val inbox by lazy { OrderInbox(this) }
    internal val vault by lazy { Vault(this) }
    internal var keys by mutableStateOf(Keys())
    internal var vaultError by mutableStateOf(false)
    internal var costRequest by mutableStateOf<CostRequest?>(null)
    internal var costRevision by mutableIntStateOf(0)
    internal var tab by mutableIntStateOf(0)
    internal var engine by mutableStateOf<Engine?>(null)
    internal var salesDetail by mutableStateOf<String?>(null)
    internal var report by mutableStateOf(reportOptions.first().id)
    override fun onCreate() {
        super.onCreate()
        runCatching { vault.read() }.onSuccess { keys=it }.onFailure { vaultError=true }
        OrderNotice.register(this)
        schedule()
    }
    internal fun reports():Engine = engine ?: Engine(this,keys).also{engine=it}
    private var orderOrigin:String?=null
    internal fun openOrder(key:String,fromNotice:Boolean=false){
        if(!keys.ready || !key.matches(Regex("(wb-fbs|wb-fbw|ozon-fbs|ozon-fbo):.+")))return
        orderOrigin=if(fromNotice)"inbox" else salesDetail?.takeIf{it in listOf("orders","today","inbox")}
        navigate(0,"order:"+key)
    }
    internal fun goBack(){
        if(tab==1){
            val current=report
            reports().dismissProductPicker { if(tab==1 && report==current)navigate(0) }
            return
        }
        navigate(0,if(salesDetail?.startsWith("order:")==true)orderOrigin else null)
    }
    internal fun navigate(target:Int, name:String?=null,openDaily:Boolean=false,month:Int=0) {
        salesDetail=name?.takeIf{target==0 && (it in listOf("today","week","orders","inbox","buyouts") || it.startsWith("order:"))}
        if(name!=null && target==1) report=name
        tab=target
        if(keys.ready && tab!=2) reports().show(tab,salesDetail?:report,openDaily,month)
    }
    internal fun importKeys(k:Keys) {
        vault.write(k)
        costRequest=null
        HistoryNotice.clear(this)
        OrderNotice.clear(this)
        WidgetFeedback.reset()
        engine?.close()
        engine=null
        keys=k
        OrderWake.arm(this)
        vaultError=false
        refreshWidgets()
        navigate(0)
    }
}

class MainActivity: ComponentActivity() {
    private var notificationRevision by mutableIntStateOf(0)
    companion object { @Volatile internal var visible:MainActivity?=null }
    private val historyPermission=registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()){
        OrderWake.arm(app)
        app.engine?.refreshHistoryNotice()
    }
    internal fun askForHistoryNotifications(){
        if(android.os.Build.VERSION.SDK_INT>=33)historyPermission.launch(android.Manifest.permission.POST_NOTIFICATIONS)
    }
    private val sourcePermission=registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult()){
        if(packageManager.canRequestPackageInstalls())Updates.check(app,true)
    }
    internal fun allowInstall(){
        sourcePermission.launch(Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,android.net.Uri.parse("package:"+packageName)))
    }
    private fun offerOrderPermission(){
        if(android.os.Build.VERSION.SDK_INT<33 || (app.keys.wb.isBlank() && app.keys.client.isBlank()))return
        val prefs=getSharedPreferences("alerts",MODE_PRIVATE)
        if(!prefs.getBoolean("asked",false)){
            prefs.edit().putBoolean("asked",true).apply()
            if(!OrderNotice.enabled(this))askForHistoryNotifications()
        }
    }
    override fun onResume(){super.onResume();visible=this;notificationRevision++;OrderWake.arm(app);app.engine?.resumeOrders();app.engine?.refreshHistoryNotice();offerOrderPermission()}
    override fun onPause(){if(visible===this) visible=null;super.onPause()}
    private val app get()= application as Workshop
    private fun route(intent:Intent) {
        when(intent.action) {
            Intent.ACTION_SEND -> {
                app.costRequest=sharedCosts(intent)
                setIntent(Intent(this,MainActivity::class.java))
                app.navigate(2)
            }
            "workshop.history" -> {
                when(intent.getStringExtra("kind")){
                    "ads" -> app.navigate(1,"promotion",openDaily=true)
                    "money" -> app.navigate(1,"accruals")
                    "finance" -> app.navigate(1,"finance")
                    else -> app.navigate(0)
                }
                app.engine?.scrollToHistory()
            }
            "workshop.financeCurrent" -> app.navigate(1,"accruals",openDaily=true,month=1)
            "workshop.financePrevious" -> app.navigate(1,"accruals",openDaily=true,month=2)
            "workshop.finance" -> app.navigate(1,"accruals",openDaily=true)
            "workshop.ads" -> app.navigate(1,"promotion",openDaily=true)
            "workshop.buyouts" -> app.navigate(0,"buyouts")
            "workshop.week" -> app.navigate(0,"week")
            "workshop.today" -> app.navigate(0,"today")
            "workshop.order" -> {
                val path=intent.data?.pathSegments
                if(path?.size==2 && path[0]==app.keys.space)app.openOrder(path[1],fromNotice=true)
                else app.navigate(0)
            }
            "workshop.sales" -> app.navigate(0)
            "workshop.settings" -> app.navigate(2)
        }
    }
    override fun onNewIntent(intent:Intent) { super.onNewIntent(intent);setIntent(intent);route(intent);Updates.checkOnLaunch(app) }
    override fun onDestroy() { app.engine?.detach(this); super.onDestroy() }
    override fun onCreate(savedInstanceState:Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        // A restored task must not replay a notification after it was marked unread again.
        if(lastNonConfigurationInstance==null && (savedInstanceState==null || (intent.action!="workshop.order" && intent.action!=Intent.ACTION_SEND))) route(intent)
        setContent {
            val dark=isSystemInDarkTheme()
            val colors=if(dark) darkColorScheme(primary=Color(0xFFA9D7AC),surface=Color(0xFF13221D),
                background=Color(0xFF101A16), secondaryContainer=Color(0xFF375644),onSecondaryContainer=Color(0xFFD8F6DC))
            else lightColorScheme(primary=Color(0xFF2E624B),surface=Color(0xFFF7FAF6),
                background=Color(0xFFF2F6F1), secondaryContainer=Color(0xFFD6EBD4),onSecondaryContainer=Color(0xFF153827))
            MaterialTheme(colorScheme=colors) {
                app.costRequest?.let{request->key(request){CostImport(app,request)}}
                val tab=if(app.keys.ready) app.tab else 2
                val labels=listOf("Продажи","Аналитика","Настройки")
                val icons=listOf(Icons.Default.ShoppingCart,Icons.AutoMirrored.Filled.List,Icons.Default.Settings)
                BackHandler(enabled=(tab!=0 || app.salesDetail!=null) && app.keys.ready){app.goBack()}
                Scaffold(bottomBar={
                    if(app.keys.ready) NavigationBar(containerColor=colors.surface){
                        labels.forEachIndexed { index,title ->
                            NavigationBarItem(selected=tab==index,onClick={app.navigate(index)},
                                label={Text(title)},icon={ Icon(icons[index],null) })
                        }
                    }
                }) { padding ->
                    Column(Modifier.padding(padding).fillMaxSize()) {
                        Row(Modifier.fillMaxWidth().padding(horizontal=if(tab==0)12.dp else 20.dp,vertical=10.dp),
                            verticalAlignment=Alignment.CenterVertically) {
                            val page=app.salesDetail
                            if(tab==0 && page!=null)IconButton(onClick={app.goBack()}){
                                Icon(Icons.AutoMirrored.Filled.ArrowBack,"Назад")
                            }
                            if(tab==1) ReportPicker(app.report,Modifier.weight(1f)){ app.navigate(1,it) }
                            else Text(when{
                                !app.keys.ready -> "Мастерская"
                                page=="inbox" -> "Уведомления"
                                page=="orders" -> "Заказы"
                                page?.startsWith("order:")==true -> "Заказ"
                                else -> labels[tab]
                            },
                                Modifier.weight(1f),style=if(tab==0)MaterialTheme.typography.titleLarge else MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)
                            if(tab==0 && page in listOf(null,"today","week")){
                                FilledTonalButton(onClick={app.navigate(0,"orders")},contentPadding=PaddingValues(horizontal=14.dp)){
                                    Text("Заказы")
                                }
                            }
                            if(tab==0 && page!="inbox")InboxButton()
                            if(tab!=0 || page==null)TextButton(onClick={app.navigate(2)}) {
                                Text(if(Updates.available!=null)"↑ "+Updates.available!!.version else "v"+BuildConfig.VERSION_NAME)
                            }
                        }
                        if(tab==2) Settings() else {
                            val engine=app.reports()
                            key(engine) {
                                AndroidView(factory={engine.attach(this@MainActivity)},modifier=Modifier.fillMaxSize(),
                                    update={engine.theme(dark)})
                            }
                        }
                    }
                }
            }
        }
        if(lastNonConfigurationInstance==null)Updates.checkOnLaunch(app)
    }

    @Composable private fun InboxButton() {
        val space=app.keys.space
        val revision by app.inbox.revision.collectAsState()
        val count by produceState(0L,space,revision){
            value=withContext(Dispatchers.IO){runCatching{app.inbox.unread(space)}.getOrDefault(0)}
        }
        IconButton(onClick={app.navigate(0,"inbox")}){
            BadgedBox(badge={if(count>0)Badge{Text(if(count>99)"99+" else count.toString())}}){
                Icon(Icons.Outlined.Notifications,if(count>0)"Уведомления, непрочитанных $count" else "Уведомления")
            }
        }
    }

    @Composable private fun Settings(){
        var pending by remember { mutableStateOf<Keys?>(null) }
        var error by remember { mutableStateOf("") }
        val k=app.keys
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(18.dp),
            verticalArrangement=Arrangement.spacedBy(16.dp)) {
            if(k.wb.isNotEmpty()||k.client.isNotEmpty())OrderControls(app,notificationRevision)
            else Text("Новые заказы WB и Ozon · подключите WB или Ozon Seller",style=MaterialTheme.typography.titleMedium)
            Card(colors=CardDefaults.cardColors(containerColor=MaterialTheme.colorScheme.secondaryContainer),
                shape=RoundedCornerShape(24.dp)) {
                Column(Modifier.fillMaxWidth().padding(20.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
                    Text(if(k.ready) "Доступы" else "Подключите площадки",style=MaterialTheme.typography.titleLarge)
                    Text("В «Мастерской» выберите «Поделиться токенами». Вставьте скопированный набор сюда. Если перенесли его файлом, скопируйте весь текст файла.")
                    if(k.ready) Text(describe(k))
                    if(app.vaultError) Text("Не удалось открыть хранилище. Импортируйте ключи повторно.")
                    Button(onClick={
                        val text=getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0)?.text
                        pending=runCatching{Keys.parse(text?.toString().orEmpty(),k)}.getOrNull()
                        error=if(pending==null) "Нужен корректный набор ключей «Мастерской» версии 1. Доступы не изменены." else ""
                    },modifier=Modifier.fillMaxWidth().heightIn(min=50.dp)){Text("Вставить ключи из буфера")}
                    if(error.isNotBlank()) Text(error,color=MaterialTheme.colorScheme.error)
                }
            }
            Text("История хранится на этом устройстве. После импорта удалите файл с ключами и очистите буфер обмена.",
                style=MaterialTheme.typography.bodyMedium)
            if(k.ready) OutlinedButton(onClick={app.reports().catalogue();app.navigate(0)},modifier=Modifier.fillMaxWidth()){
                Text("Обновить список товаров")
            }
            if(k.wb.isNotEmpty()||k.client.isNotEmpty())CostSettings(app)
            UpdateSettings(this@MainActivity)
        }
        pending?.let { candidate ->
            AlertDialog(onDismissRequest={pending=null},title={Text("Сохранить доступы?")},
                text={Text(describe(candidate)+"\n\nЗначения ключей скрыты. При смене кабинета будут подключены только указанные выше доступы. История каждого набора хранится отдельно.")},
                confirmButton={TextButton(onClick={
                    pending=null
                    runCatching{app.importKeys(candidate);offerOrderPermission()}.onFailure{error="Ошибка сохранения. Проверьте свободное место."}
                }){Text("Сохранить")}},dismissButton={TextButton(onClick={pending=null}){Text("Отмена")}})
        }
    }
    private fun describe(k:Keys)=listOf("Wildberries" to k.wb,"Ozon Seller" to k.client,"Ozon Performance" to k.adsId)
        .joinToString("\n"){(title,value)->"$title  ·  "+if(value.isBlank()) "нет ключа" else "ключ указан"}
}
