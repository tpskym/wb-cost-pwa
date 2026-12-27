package ru.tpskym.workshop

import java.security.MessageDigest

// This digest is the account-specific input to the shared, encrypted feed.
// Neither the source tokens nor the digest are written to the widget store.
internal fun liveKeyFor(keys:Keys):String {
    if(keys.wb.isBlank() && keys.client.isBlank())return ""
    val input=listOf("workshop:live:v1",keys.wb.trim(),keys.client.trim(),keys.ozon.trim()).joinToString("\n")
    return MessageDigest.getInstance("SHA-256").digest(input.toByteArray()).joinToString(""){"%02x".format(it)}
}

private const val liveRoot="https://firestore.googleapis.com/v1/projects/masterskaya-513511/databases/(default)/documents/live/"
private val liveId=Regex("[0-9a-f]{64}")
internal fun liveReadAllowed(address:String,method:String,body:String)=
    method=="GET" && body.isEmpty() && address.startsWith(liveRoot) && liveId.matches(address.removePrefix(liveRoot))
