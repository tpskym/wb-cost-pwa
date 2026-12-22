package ru.tpskym.workshop

internal object Versions {
    private val pattern=Regex("""android-v([1-9][0-9]{0,4})\.(0|[1-9][0-9]?)\.(0|[1-9][0-9]?)""")
    fun code(tag:String):Long?{
        val (major,minor,patch)=pattern.matchEntire(tag)?.destructured?:return null
        return major.toLong()*10000+minor.toLong()*100+patch.toLong()
    }
}
