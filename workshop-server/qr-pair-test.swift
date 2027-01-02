// swiftc QRPair.swift qr-pair-test.swift -o /tmp/test-pair && /tmp/test-pair
import Foundation
import CryptoKit
import Darwin

private struct Client {
    let host: String
    let port: UInt16
    let key: SymmetricKey
    init(_ qr: String) {
        let fields = qr.components(separatedBy: "|")
        precondition(fields.count == 4 && fields[0] == "workshop-pair-v1")
        host = fields[1]
        port = UInt16(fields[2])!
        key = SymmetricKey(data: Data(base64Encoded: fields[3])!)
        precondition(key.bitCount == 256)
    }

    func openSocket() -> Int32 {
        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = port.bigEndian
        addr.sin_addr.s_addr = inet_addr(host)
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        let result = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                connect(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        if result != 0 { close(fd); return -1 }
        return fd
    }

    func writeFrame(_ fd: Int32, _ name: String, _ bytes: Data) {
        let raw = try! AES.GCM.seal(bytes, using: key, authenticating: Data(name.utf8)).combined!
        let frame = withUnsafeBytes(of: UInt32(raw.count).bigEndian) { Data($0) } + raw
        for part in [frame.prefix(2), frame.dropFirst(2)] {
            precondition(part.withUnsafeBytes { write(fd, $0.baseAddress, $0.count) } == part.count)
        }
    }

    func readFrame(_ fd: Int32, _ name: String) -> Data? {
        var n: UInt32 = 0
        guard recv(fd, &n, 4, MSG_WAITALL) == 4 else { return nil }
        let count = Int(UInt32(bigEndian: n))
        precondition((29...65536).contains(count))
        var bytes = [UInt8](repeating: 0, count: count)
        precondition(recv(fd, &bytes, count, MSG_WAITALL) == count)
        let box = try! AES.GCM.SealedBox(combined: Data(bytes))
        return try! AES.GCM.open(box, using: key, authenticating: Data(name.utf8))
    }
}

@main private enum PairTest {
    static let tests = ["pass", "refused", "invalid phone", "denied", "cancel", "expiry"]
    static var pair: QRPair?
    static var result: String?
    static var invitation = Data("synthetic setup".utf8)
    static var phone = Data("synthetic phone".utf8)

    static func run(_ index: Int) {
        guard index < tests.count else { print("QRPair: 6 scenarios passed"); exit(0) }
        let test = tests[index]
        let suffix = "000102030405060708090A0B0C0D0E0F"
        var registrations = 0
        var approvals = 0
        pair = QRPair(lifetime: test == "expiry" ? 0.3 : 300)
        result = nil
        pair!.start(ready: { qr in
            let client = Client(qr)
            if test == "cancel" { pair!.cancel() }
            DispatchQueue.global().async {
                if test == "expiry" { usleep(450000) }
                else if test != "cancel" {
                    let malformed = client.openSocket()
                    precondition(malformed >= 0)
                    var size = UInt32.max
                    precondition(write(malformed, &size, 4) == 4)
                    precondition(client.readFrame(malformed, "ignore") == nil)
                    close(malformed)
                    let invalid = client.openSocket()
                    client.writeFrame(invalid, "other", Data(0..<16))
                    precondition(client.readFrame(invalid, "ignore") == nil)
                    close(invalid)
                    let fd = client.openSocket()
                    client.writeFrame(fd, "hello", Data(0..<16))
                    let setup = client.readFrame(fd, "setup:" + suffix)
                    if test == "denied" {
                        precondition(setup == nil)
                    } else {
                        precondition(setup == invitation)
                        client.writeFrame(fd, test == "invalid phone" ? "phone:bad" : "phone:" + suffix, phone)
                        let reply = client.readFrame(fd, "result:" + suffix)
                        if test == "invalid phone" { precondition(reply == nil) }
                        else { precondition(reply == Data((test == "pass" ? "OK" : "ERROR").utf8)) }
                    }
                    close(fd)
                }
                usleep(100000)
                precondition(client.openSocket() == -1)
                DispatchQueue.main.async {
                    precondition(result != nil && (result == "") == (test == "pass"))
                    if test == "expiry" { precondition(result?.contains("истёк") == true) }
                    precondition(approvals == (["cancel", "expiry"].contains(test) ? 0 : 1))
                    precondition(registrations == (["refused", "pass"].contains(test) ? 1 : 0))
                    print("✓", test)
                    run(index + 1)
                }
            }
        }, approve: { code in
            precondition(code == "0001-0203-0405")
            approvals += 1
            return test == "denied" ? nil : invitation
        }, register: { data in
            registrations += 1
            precondition(data == phone)
            return test == "pass"
        }, finish: { message in
            precondition(result == nil)
            result = message
            if !message.isEmpty { print(message) }
        })
    }

    static func main() {
        signal(SIGPIPE, SIG_IGN)
        for ip in ["10.1.1.1", "172.16.0.1", "172.31.0.1", "192.168.8.8"] { precondition(QRPair.local(ip)) }
        for ip in ["127.0.0.1", "172.32.0.1", "172.15.0.1", "8.8.8.8", "::1"] { precondition(!QRPair.local(ip)) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { print("Timeout"); exit(1) }
        run(0)
        dispatchMain()
    }
}
