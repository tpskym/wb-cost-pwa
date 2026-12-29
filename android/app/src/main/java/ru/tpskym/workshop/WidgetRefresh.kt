package ru.tpskym.workshop

// Keep the native provider list and the JS request names in one explicit mapping.
internal fun widgetScope(index:Int):String=when(index){
    0,13 -> "ads"
    1,4,7 -> "sales"
    2,5,8 -> "wb"
    3,6,9 -> "ozon"
    10 -> "today"
    11 -> "cart"
    12 -> "combined"
    14 -> "finance"
    15 -> "current"
    16 -> "previous"
    17 -> "buyouts"
    else -> error("Unknown widget")
}

internal data class RefreshState(
    val token:String="",val start:Long=0,val visibleSince:Long=0,
    val loading:Boolean=false,val problem:String="",val direct:ReportRun?=null
)

internal object WidgetFeedback {
    private val states=mutableMapOf<Int,RefreshState>()
    @Volatile var writeFailed=false
    @Synchronized fun state(id:Int)=states[id]?:RefreshState()
    @Synchronized fun begin(id:Int,token:String,start:Long,visibleSince:Long,direct:ReportRun?=null):Boolean{
        if(state(id).loading)return false
        states[id]=RefreshState(token,start,visibleSince,true,direct=direct)
        return true
    }
    // Retain a completed latch until the matching worker observes the outcome.
    // The next tap, deletion or account change drops it.
    @Synchronized fun direct(id:Int,token:String)=states[id]?.takeIf{it.token==token}?.direct
    @Synchronized fun finish(id:Int,token:String,problem:String):Boolean {
        val old=state(id)
        if(old.token!=token||!old.loading)return false
        states[id]=old.copy(loading=false,problem=problem)
        return true
    }
    @Synchronized fun recovered(id:Int,token:String){
        val old=states[id]?:return
        if(old.token==token&&!old.loading)states[id]=old.copy(problem="")
    }
    @Synchronized fun remove(id:Int){states.remove(id)}
    @Synchronized fun reset(){states.clear();writeFailed=false}
}

internal const val BUYOUT_TIMEOUT_MS=20_000L

// The budget includes WorkManager queue time. A reboot invalidates old clicks.
internal fun widgetRemaining(clicked:Long,now:Long):Long =
    if(clicked<0 || now<clicked)0L else (BUYOUT_TIMEOUT_MS-(now-clicked)).coerceAtLeast(0L)

internal fun priorityWidget(scope:String)=when(scope){
    "sales","wb","ozon","today","buyouts" -> true
    else -> false
}

// A regular report may finish for the very same scope. Only an exact token
// can release its manual waiters. WebView snapshot writes read active off-main.
internal class WidgetRequests {
    private val pending=mutableMapOf<String,String>()
    private var sequence=0L
    @Synchronized fun begin(scope:String):String? {
        if(scope in pending)return null
        val prefix=if(scope=="buyouts")"manual-buyouts-" else "manual-orders-"
        return (prefix+(++sequence)).also{pending[scope]=it}
    }
    @Synchronized fun complete(token:String):String? {
        val scope=pending.entries.firstOrNull{it.value==token}?.key?:return null
        pending.remove(scope)
        return scope
    }
    @Synchronized fun forget(scope:String){pending.remove(scope)}
    @Synchronized fun active()=pending.isNotEmpty()
}
