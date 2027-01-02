package ru.tpskym.workshop

import android.app.Application
import android.content.ClipboardManager
import android.content.Intent
import android.os.Bundle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.vectorResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.style.TextAlign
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
    internal var photoVisible by mutableStateOf(false)
    internal var salesDetail by mutableStateOf<String?>(null)
    internal var report by mutableStateOf(reportOptions.first().id)
    override fun onCreate() {
        super.onCreate()
        runCatching { vault.read() }.onSuccess { keys=it }.onFailure { vaultError=true }
        OrderNotice.register(this)
        AndroidUpdate.register(this)
        MacLink.restore(this)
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
        if(tab!=1 && !photoVisible){
            navigate(0,if(salesDetail?.startsWith("order:")==true)orderOrigin else null)
            return
        }
        val currentTab=tab
        val current=report
        val page=salesDetail
        reports().dismissReportDialog {
            if(tab==currentTab && report==current && salesDetail==page)
                navigate(0,if(page?.startsWith("order:")==true)orderOrigin else null)
        }
    }
    internal fun navigate(target:Int, name:String?=null,openDaily:Boolean=false,month:Int=0) {
        salesDetail=name?.takeIf{
            (target==0 && (it in listOf("today","week","orders","inbox","buyouts") || it.startsWith("order:"))) ||
                (target==3 && (it=="returns" || it.startsWith("returns:")))
        }
        if(name!=null && target==1) report=name
        tab=target
        if(keys.ready && tab!=2) reports().show(tab,salesDetail?:report,openDaily,month)
    }
    internal fun importKeys(k:Keys,registration:org.json.JSONObject?=null) {
        val keepSetup=registration!=null
        val changed=k.space!=keys.space
        vault.write(k,registration?:MacLink.config?.takeUnless{changed})
        if(changed)MacLink.forget()
        if(!keepSetup)costRequest=null
        HistoryNotice.clear(this)
        OrderNotice.clear(this)
        WidgetFeedback.reset()
        engine?.close()
        engine=null
        keys=k
        vaultError=false
        refreshWidgets()
        navigate(if(keepSetup)2 else 0)
    }
}

class MainActivity: ComponentActivity() {
    companion object { @Volatile internal var visible:MainActivity?=null }
    private val historyPermission=registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()){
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
    internal fun offerOrderPermission(){
        if(android.os.Build.VERSION.SDK_INT<33 || (app.keys.wb.isBlank() && app.keys.client.isBlank()))return
        val prefs=getSharedPreferences("alerts",MODE_PRIVATE)
        if(!prefs.getBoolean("asked",false)){
            prefs.edit().putBoolean("asked",true).apply()
            if(!OrderNotice.enabled(this))askForHistoryNotifications()
        }
    }
    override fun onResume(){super.onResume();visible=this;app.engine?.motion();app.engine?.resumeOrders();app.engine?.refreshHistoryNotice();offerOrderPermission()}
    override fun onPause(){if(visible===this) visible=null;super.onPause()}
    private val app get()= application as Workshop
    private var showUpdates by mutableStateOf(false)
    private fun route(intent:Intent) {
        when(intent.action) {
            // Foreground and FCM launcher taps both run the normal GitHub check on launch.
            Intent.ACTION_MAIN -> if(intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY==0 &&
                AndroidUpdate.newer(intent.getStringExtra(AndroidUpdate.field))){
                intent.removeExtra(AndroidUpdate.field)
                showUpdates=true
                app.navigate(2)
            }
            Intent.ACTION_SEND,Intent.ACTION_VIEW -> {
                // A task from an older APK can still target this component.
                setIntent(Intent(this,MainActivity::class.java))
            }
            ImportActivity.action -> {
                setIntent(Intent(this,MainActivity::class.java))
                app.costRequest=ImportActivity.consume(intent) ?: return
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
            "workshop.returns" -> {
                val uri=intent.data
                val path=uri?.pathSegments
                val report=path?.getOrNull(1)
                if(uri?.scheme=="workshop" && uri.authority=="returns" && path?.size==2 &&
                    path[0]==app.keys.space && report!=null &&
                    (report=="returns" || (report.matches(Regex("returns:[0-9]{4}-[0-9]{2}-[0-9]{2}:(wb|ozon)")) &&
                        runCatching{java.time.LocalDate.parse(report.split(':')[1])}.isSuccess)))
                    app.navigate(3,report)
                else app.navigate(0)
            }
            "workshop.week" -> app.navigate(0,"week")
            "workshop.today" -> app.navigate(0,"today")
            "workshop.order" -> {
                val path=intent.data?.pathSegments
                if(path?.size==2 && path[0]==app.keys.space)app.openOrder(path[1],fromNotice=true)
                else app.navigate(0)
            }
            "workshop.sales" -> app.navigate(0)
            "workshop.updates" -> {showUpdates=true;app.navigate(2)}
            "workshop.settings" -> app.navigate(2)
        }
    }
    override fun onNewIntent(intent:Intent) { super.onNewIntent(intent);setIntent(intent);route(intent);if(intent.action!="workshop.updates")Updates.checkOnLaunch(app) }
    override fun onDestroy() { app.engine?.detach(this); super.onDestroy() }
    override fun onCreate(savedInstanceState:Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        // A restored task must not replay a notification after it was marked unread again.
        if(lastNonConfigurationInstance==null && (savedInstanceState==null || intent.action!="workshop.order")) route(intent)
        setContent {
            val dark=isSystemInDarkTheme()
            val tab=if(app.keys.ready) app.tab else 2
            val target=workshopColors(tab,dark)
            val accent by animateColorAsState(target.primary,tween(150),label="Section accent")
            val tint by animateColorAsState(target.secondaryContainer,tween(150),label="Section surface")
            val colors=target.copy(primary=accent,secondary=accent,primaryContainer=tint,
                secondaryContainer=tint,onSecondaryContainer=accent,onPrimaryContainer=accent)
            val shapes=Shapes(small=RoundedCornerShape(16.dp),medium=RoundedCornerShape(24.dp),
                large=RoundedCornerShape(28.dp),extraLarge=RoundedCornerShape(32.dp))
            MaterialTheme(colorScheme=colors,shapes=shapes) {
                app.costRequest?.let{request->key(request){CostImport(app,request)}}
                // Orders and Sales share the same engine, but have separate navigation items.
                val page=app.salesDetail
                val labels=listOf("Продажи","Детали","Заказы","Аналитика","Настройки")
                val icons=listOf(Icons.Default.ShoppingCart,Icons.Default.DateRange,
                    ImageVector.vectorResource(R.drawable.report_receipt),Icons.AutoMirrored.Filled.List,Icons.Default.Settings)
                val selected=when{
                    tab==3 -> 1
                    tab==2 -> 4
                    tab==1 -> 3
                    page=="orders" || page?.startsWith("order:")==true -> 2
                    else -> 0
                }
                BackHandler(enabled=(tab!=0 || app.salesDetail!=null || app.photoVisible) && app.keys.ready){app.goBack()}
                Scaffold(bottomBar={
                    if(app.keys.ready) BoxWithConstraints(Modifier.fillMaxWidth()) {
                        val itemWidth=maxWidth/labels.size
                        val maxLabelSize=with(LocalDensity.current){ (itemWidth/5.8f).toSp() }
                        NavigationBar(containerColor=colors.surface,tonalElevation=0.dp){
                            labels.forEachIndexed { index,title ->
                                NavigationBarItem(selected=selected==index,onClick={
                                    when(index){
                                        0 -> app.navigate(0)
                                        1 -> app.navigate(3)
                                        2 -> app.navigate(0,"orders")
                                        3 -> app.navigate(1)
                                        4 -> app.navigate(2)
                                    }
                                },
                                    colors=NavigationBarItemDefaults.colors(selectedIconColor=colors.primary,
                                         unselectedIconColor=colors.onSurfaceVariant,unselectedTextColor=colors.onSurfaceVariant,selectedTextColor=colors.primary,indicatorColor=colors.secondaryContainer),
                                    label={
                                        Text(title,modifier=Modifier.requiredWidth(itemWidth-4.dp),
                                            textAlign=TextAlign.Center,maxLines=1,overflow=TextOverflow.Ellipsis,
                                            fontSize=minOf(12f,maxLabelSize.value).sp,
                                            letterSpacing=0.sp,
                                            fontWeight=if(selected==index)FontWeight.SemiBold else FontWeight.Normal)
                                    },icon={ Icon(icons[index],null) })
                            }
                        }
                    }
                }) { padding ->
                    Column(Modifier.padding(padding).fillMaxSize()) {
                        Row(Modifier.fillMaxWidth().padding(horizontal=16.dp,vertical=12.dp),
                            verticalAlignment=Alignment.CenterVertically) {
                            if(tab==0 && page!=null)IconButton(onClick={app.goBack()}){
                                Icon(Icons.AutoMirrored.Filled.ArrowBack,"Назад")
                            }
                            if(tab==1) ReportPicker(app.report,Modifier.weight(1f)){ app.navigate(1,it) }
                            else Text(when{
                                !app.keys.ready -> "Мастерская"
                                tab==3 -> "Заказы и выкупы"
                                page=="inbox" -> "Уведомления"
                                page=="orders" -> "Заказы"
                                page?.startsWith("order:")==true -> "Заказ"
                                else -> labels[selected]
                            },
                                Modifier.weight(1f),style=if(tab==0)MaterialTheme.typography.titleLarge else MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)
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
        if(lastNonConfigurationInstance==null && intent.action!="workshop.updates")Updates.checkOnLaunch(app)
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

    @Composable private fun ServerStatus(k:Keys)=key(k.space) {
        val reading by produceState<Pair<org.json.JSONObject?,Long>?>(null) {
            while(true){
                val data=withContext(Dispatchers.IO){app.serverSnapshot(k.space)}
                value=data to System.currentTimeMillis()
                kotlinx.coroutines.delay(5000)
            }
        }
        val server=reading?.first
        val now=reading?.second?:0L
        val offline=server?.optBoolean("offline")==true
        val at=server?.optLong("at")?:0L
        val title=when {
            at==0L->"Ожидаем данные Firebase"
            offline->"Сохранённая копия · связь не подтверждена"
            serverLate(at,now)->"Больше 20 минут без обновлений"
            else->"Сервер на связи"
        }
        Card(colors=CardDefaults.cardColors(containerColor=MaterialTheme.colorScheme.secondaryContainer),
            shape=RoundedCornerShape(24.dp)) {
            Column(Modifier.fillMaxWidth().padding(20.dp),verticalArrangement=Arrangement.spacedBy(10.dp)) {
                Text("Сервер Mac",style=MaterialTheme.typography.titleLarge)
                Text(title,style=MaterialTheme.typography.titleMedium)
                if(server!=null){
                    Text("Последнее обновление · ${serverTime(at)} МСК")
                    Text("Успешные проверки · МСК",style=MaterialTheme.typography.labelLarge)
                    for((name,stamp) in listOf("WB" to server.optLong("wb"),"Ozon" to server.optLong("ozon"))){
                        if(if(name=="WB")k.wb.isBlank() else k.client.isBlank())continue
                        val delay=if(!offline&&serverLate(stamp,now))" · задержка" else ""
                        Text("$name · ${serverTime(stamp)}$delay")
                    }
                    server.optJSONObject("recovery")?.let { r->
                        val done=r.optInt("done")
                        val total=r.optInt("total")
                        val complete=r.optBoolean("complete")
                        val label=if(complete)"Восстановление завершено" else "Восстановление"
                        HorizontalDivider()
                        Text("$label · $done из $total дн.",style=MaterialTheme.typography.titleMedium)
                        if(!complete&&total>0)LinearProgressIndicator(progress={done.toFloat()/total},modifier=Modifier.fillMaxWidth())
                        fun date(field:String)=java.time.LocalDate.parse(r.getString(field))
                            .format(java.time.format.DateTimeFormatter.ofPattern("dd.MM.yyyy"))
                        Text("${date("from")} – ${date("to")}")
                        Text("Заказы, выкупы и финансы по дням",style=MaterialTheme.typography.bodyMedium)
                        if(r.optBoolean("truncated"))Text("Даты до ${date("from")} не входят в восстановление.")
                    }
                }
            }
        }
    }

    @Composable private fun Settings(){
        var pending by remember { mutableStateOf<Keys?>(null) }
        var error by remember { mutableStateOf("") }
        val k=app.keys
        val scroll=rememberScrollState()
        // UpdateSettings is the last card. Measure the viewport from that edge
        // on notification entry so async server details cannot push it away.
        // Consume each tap once. A drag remains under the user's control.
        var fromUpdate by rememberSaveable { mutableStateOf(showUpdates) }
        LaunchedEffect(showUpdates){
            if(showUpdates){
                fromUpdate=true
                scroll.scrollTo(0)
                showUpdates=false
            }
        }
        Column(Modifier.fillMaxWidth().verticalScroll(scroll,reverseScrolling=fromUpdate).padding(horizontal=16.dp,vertical=12.dp),
            verticalArrangement=Arrangement.spacedBy(16.dp)) {
            QRPair(this@MainActivity,app)
            if(k.wb.isNotEmpty()||k.client.isNotEmpty()){
                ServerStatus(k)
                OrderControls(app)
            }
            else Text("Заказы и выкупы · подключите WB или Ozon Seller",style=MaterialTheme.typography.titleMedium)
            Card(colors=CardDefaults.cardColors(containerColor=MaterialTheme.colorScheme.secondaryContainer),
                shape=MaterialTheme.shapes.medium) {
                Column(Modifier.fillMaxWidth().padding(20.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
                    Text(if(k.ready) "Доступы" else "Подключите площадки",style=MaterialTheme.typography.titleLarge)
                    Text("В «Мастерской» выберите «Поделиться токенами». Вставьте скопированный набор сюда. Если перенесли его файлом, скопируйте весь текст файла.")
                    if(k.ready) Text(describe(k))
                    if(app.vaultError) Text("Не удалось открыть хранилище. Импортируйте ключи повторно.",color=MaterialTheme.colorScheme.error)
                    Button(onClick={
                        val text=getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0)?.text
                        pending=runCatching{Keys.parse(text?.toString().orEmpty(),k)}.getOrNull()
                        error=if(pending==null) "Нужен корректный набор ключей «Мастерской» версии 1. Доступы не изменены." else ""
                    },modifier=Modifier.fillMaxWidth().heightIn(min=50.dp)){Text("Вставить ключи из буфера")}
                    if(error.isNotBlank()) Text(error,color=MaterialTheme.colorScheme.error)
                }
            }
            Text("Данные поступают через Firebase с сервера Mac. Укажите те же ключи WB и Ozon, что на сервере. История сохраняется на телефоне. После импорта удалите файл с ключами и очистите буфер обмена.",
                style=MaterialTheme.typography.bodyMedium)
            if(k.ready) FilledTonalButton(onClick={app.reports().catalogue();app.navigate(0)},modifier=Modifier.fillMaxWidth()){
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
    private fun describe(k:Keys)=listOf("Wildberries" to k.wb,"Ozon Seller" to k.client,"Ozon Performance на Mac" to k.client)
        .joinToString("\n"){(title,value)->"$title  ·  "+if(value.isBlank()) "нет ключа" else if(title=="Ozon Performance на Mac") "через сервер" else "ключ указан"}
}

private fun workshopColors(tab:Int,dark:Boolean):ColorScheme {
    val accent=when(tab){
        1 -> if(dark)Color(0xFF92DDD7) else Color(0xFF156560)
        2 -> if(dark)Color(0xFFB5CBEE) else Color(0xFF415F89)
        else -> if(dark)Color(0xFF9DDFC1) else Color(0xFF246850)
    }
    val tint=when(tab){
        1 -> if(dark)Color(0xFF193E40) else Color(0xFFD8F1EF)
        2 -> if(dark)Color(0xFF263B54) else Color(0xFFE1EBFA)
        else -> if(dark)Color(0xFF204638) else Color(0xFFD5EFE2)
    }
    val base=if(dark)darkColorScheme(
        background=Color(0xFF12191D),surface=Color(0xFF192328),surfaceContainerHigh=Color(0xFF253139),
        surfaceContainerHighest=Color(0xFF233244),onSurface=Color(0xFFECF1F4),onBackground=Color(0xFFECF1F4),
        onSurfaceVariant=Color(0xFFCBD6DF),outline=Color(0xFF92A6BB),error=Color(0xFFFFB4AE))
    else lightColorScheme(
        background=Color(0xFFF6F7F9),surface=Color.White,surfaceContainerHigh=Color(0xFFF0F4FA),
        surfaceContainerHighest=Color(0xFFEBF0F8),onSurface=Color(0xFF20333B),onBackground=Color(0xFF20333B),
        onSurfaceVariant=Color(0xFF43586B),outline=Color(0xFF7C8FA2),error=Color(0xFFA42E33))
    val inverse=if(dark)Color(0xFF10252B) else Color.White
    return base.copy(primary=accent,onPrimary=inverse,secondary=accent,onSecondary=inverse,
        surfaceTint=accent,surfaceContainerHighest=if(dark)Color(0xFF202F40) else Color(0xFFEBF1FA),primaryContainer=tint,secondaryContainer=tint,
        onPrimaryContainer=accent,onSecondaryContainer=accent)
}
