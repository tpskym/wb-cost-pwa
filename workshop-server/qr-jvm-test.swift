import Foundation

@main private enum Interop {
    static var pair: QRPair?
    static var client: Process?
    static var status: String?
    static var codeMatched = false
    static var registered = false

    static func run(_ ok: Bool) {
        let session = QRPair()
        let pipe = Pipe()
        let java = Process()
        java.executableURL = URL(fileURLWithPath: "/usr/bin/java")
        java.arguments = ["-cp", CommandLine.arguments[1], "ru.tpskym.workshop.QRWireProbeKt", ok ? "OK" : "ERROR"]
        java.standardInput = pipe
        java.standardOutput = FileHandle.nullDevice
        java.standardError = FileHandle.nullDevice
        java.terminationHandler = { process in
            DispatchQueue.main.async {
                precondition(process.terminationStatus == 0, "JVM interop failed")
                precondition(codeMatched && registered)
                precondition(status != nil && (status == "") == ok)
                print("Swift ↔ Kotlin JVM · comparison matched · setup + phone ·", ok ? "OK" : "ERROR")
                if ok { run(false) } else { exit(0) }
            }
        }
        pair = session
        client = java
        status = nil
        codeMatched = false
        registered = false
        session.start(ready: { qr in
            try! java.run()
            pipe.fileHandleForWriting.write(Data((qr + "\n").utf8))
        }, approve: { comparison in
            pipe.fileHandleForWriting.write(Data((comparison + "\n").utf8))
            pipe.fileHandleForWriting.closeFile()
            return Data(#"{"fixture":"Мак"}"#.utf8)
        }, register: { phone in
            precondition(phone == Data(#"{"fixture":"Телефон"}"#.utf8))
            // The Kotlin client submits the fixture only after comparing both codes.
            codeMatched = true
            registered = true
            return ok
        }, finish: { message in
            precondition(status == nil)
            status = message
        })
    }

    static func main() {
        signal(SIGPIPE, SIG_IGN)
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { print("JVM interop timeout"); exit(1) }
        run(true)
        dispatchMain()
    }
}
