package ru.tpskym.workshop

import android.app.Activity
import android.content.ClipData
import android.content.ContentResolver
import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import java.util.UUID

// The launcher task may be rebuilt from its original Intent after an APK
// update, even with no savedInstanceState. Only a fresh share creates a ticket.
class ImportActivity : Activity() {
    internal companion object {
        const val action = "workshop.consumeImport"
        private var pending: Pair<String, CostRequest>? = null

        fun consume(intent: Intent): CostRequest? {
            val current = pending ?: return null
            if (intent.action != action || intent.getStringExtra("ticket") != current.first) return null
            pending = null
            return current.second
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        try {
            if (savedInstanceState != null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
            if (intent.action != Intent.ACTION_SEND && intent.action != Intent.ACTION_VIEW) return
            val request = sharedCosts(intent)
            val ticket = UUID.randomUUID().toString()
            val target = Intent(this, MainActivity::class.java)
                .setAction(action)
                .putExtra("ticket", ticket)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            // Forward only the temporary read grant. Never copy shared text,
            // credentials, nested intents or write permissions into the root task.
            request.uri?.takeIf { it.scheme == ContentResolver.SCHEME_CONTENT }?.let {
                target.clipData = ClipData.newRawUri("JSON", it)
                target.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            pending = ticket to request
            try {
                startActivity(target)
            } catch (_: RuntimeException) {
                pending = null
                Toast.makeText(this, "Не удалось открыть файл для импорта", Toast.LENGTH_LONG).show()
            }
        } finally {
            finish()
        }
    }
}
