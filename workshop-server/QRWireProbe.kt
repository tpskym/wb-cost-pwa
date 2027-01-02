package ru.tpskym.workshop

import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.Socket

// stdin/stdout are private pipes to the Swift harness. Never print the QR or code.
fun main(args:Array<String>) {
    val wire=QRWire.parse(readln())
    Socket().use { socket ->
        socket.connect(wire.address, 4000)
        socket.soTimeout=5000
        val input=DataInputStream(socket.getInputStream())
        val output=DataOutputStream(socket.getOutputStream())
        wire.greet(output)
        check(readln()==wire.comparison)
        check(wire.setup(input)=="""{"fixture":"Мак"}""")
        wire.phone(output, """{"fixture":"Телефон"}""")
        check(wire.accepted(input)==(args.single()=="OK"))
    }
}
