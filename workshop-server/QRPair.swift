import Foundation
import CryptoKit
import Network

/// Main-queue, single-use invitation. No QR, account data or address is logged.
final class QRPair {
    private let key = SymmetricKey(size: .bits256)
    private var listener: NWListener?
    private var peers: [ObjectIdentifier: NWConnection] = [:]
    private var claimed = false
    private var started = false
    private var deadline = Date.distantPast
    private var expiry: DispatchWorkItem?
    private var completion: ((String) -> Void)?
    private var approval: ((String) -> Data?)?
    private var registration: ((Data) -> Bool)?
    private let failure = "Связь с телефоном прервалась. Проверьте подключения перед новой попыткой."
    private let expired = "Срок QR-кода истёк. Создайте новый код."

    private let lifetime: TimeInterval

    init(lifetime: TimeInterval = 300) {
        self.lifetime = min(max(lifetime, 0), 300)
    }

    static func local(_ address: String) -> Bool {
        guard let ip = IPv4Address(address) else { return false }
        let bytes = ip.rawValue
        return bytes[0] == 10 || (bytes[0] == 172 && (16...31).contains(bytes[1]))
            || (bytes[0] == 192 && bytes[1] == 168)
    }

    private static func interface() -> String? {
        var list: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&list) == 0 else { return nil }
        defer { freeifaddrs(list) }
        var item = list
        while let ptr = item {
            let entry = ptr.pointee
            item = entry.ifa_next
            guard let addr = entry.ifa_addr, addr.pointee.sa_family == AF_INET,
                  entry.ifa_flags & UInt32(IFF_UP | IFF_RUNNING) == UInt32(IFF_UP | IFF_RUNNING),
                  String(cString: entry.ifa_name).hasPrefix("en") else { continue }
            var buf = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            guard getnameinfo(addr, socklen_t(addr.pointee.sa_len), &buf, socklen_t(buf.count), nil, 0, NI_NUMERICHOST) == 0 else { continue }
            let host = String(cString: buf)
            if local(host) { return host }
        }
        return nil
    }

    func start(ready: @escaping (String) -> Void, approve: @escaping (String) -> Data?,
               register: @escaping (Data) -> Bool, finish: @escaping (String) -> Void) {
        dispatchPrecondition(condition: .onQueue(.main))
        guard !started else { return finish("Создайте новый QR-код.") }
        started = true
        completion = finish
        approval = approve
        registration = register
        guard let host = Self.interface(), let ip = IPv4Address(host) else {
            return stop("Подключите Mac к локальной сети Wi-Fi или Ethernet.")
        }
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = .hostPort(host: .ipv4(ip), port: .any)
        guard let server = try? NWListener(using: params) else { return stop(failure) }
        listener = server
        deadline = Date().addingTimeInterval(lifetime)
        let timer = DispatchWorkItem { [weak self] in
            guard let self else { return }
            self.stop(self.expired)
        }
        expiry = timer
        DispatchQueue.main.asyncAfter(deadline: .now() + lifetime, execute: timer)
        server.stateUpdateHandler = { [weak self, weak server] state in
            guard let self, self.listener != nil, !self.claimed else { return }
            switch state {
            case .ready:
                guard let port = server?.port else { return self.stop(self.failure) }
                let encoded = self.key.withUnsafeBytes { Data($0).base64EncodedString() }
                ready("workshop-pair-v1|\(host)|\(port.rawValue)|\(encoded)")
            case .failed, .waiting:
                self.stop("Не удалось открыть подключение. Проверьте доступ к локальной сети.")
            default: break
            }
        }
        server.newConnectionHandler = { [weak self] client in
            guard let self, self.active(), !self.claimed, self.peers.count < 8,
                  case .hostPort(.ipv4(let remote), _) = client.endpoint,
                  Self.local(String(describing: remote).components(separatedBy: "%")[0])
            else { return client.cancel() }
            self.accept(client)
        }
        server.start(queue: .main)
    }

    func cancel() {
        dispatchPrecondition(condition: .onQueue(.main))
        stop("Подключение отменено.")
    }

    private func active() -> Bool {
        guard completion != nil else { return false }
        if Date() >= deadline { stop(expired); return false }
        return true
    }

    private func stop(_ message: String) {
        let callback = completion
        completion = nil
        approval = nil
        registration = nil
        expiry?.cancel()
        expiry = nil
        listener?.cancel()
        listener = nil
        for client in peers.values { client.cancel() }
        peers.removeAll()
        callback?(message)
    }

    deinit {
        expiry?.cancel()
        listener?.cancel()
        for client in peers.values { client.cancel() }
    }

    private func drop(_ client: NWConnection) {
        guard peers.removeValue(forKey: ObjectIdentifier(client)) != nil else { return }
        client.cancel()
        if claimed { stop(failure) }
    }

    private func accept(_ client: NWConnection) {
        peers[ObjectIdentifier(client)] = client
        client.start(queue: .main)
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self, weak client] in
            if let self, let client, !self.claimed { self.drop(client) }
        }
        receive(client, aad: "hello", expected: 44) { [weak self, weak client] hello in
            guard let self, let client, !self.claimed else { return }
            self.claimed = true
            self.listener?.cancel()
            self.listener = nil
            for other in Array(self.peers.values) where other !== client {
                self.peers.removeValue(forKey: ObjectIdentifier(other))
                other.cancel()
            }
            let hex = hello.map { String(format: "%02X", $0) }.joined()
            let digits = stride(from: 0, to: 12, by: 4).map { String(hex.dropFirst($0).prefix(4)) }.joined(separator: "-")
            guard let setup = self.approval?(digits) else { return self.cancel() }
            guard self.active() else { return }
            self.send(client, aad: "setup:" + hex, data: setup) { [weak self, weak client] in
                guard let self, let client else { return }
                self.receive(client, aad: "phone:" + hex) { [weak self, weak client] phone in
                    guard let self, let client else { return }
                    let ok = self.registration?(phone) == true
                    guard self.active() else { return }
                    self.send(client, aad: "result:" + hex, data: Data((ok ? "OK" : "ERROR").utf8)) { [weak self] in
                        self?.stop(ok ? "" : "Не удалось сохранить телефон. Проверьте кабинеты и список устройств.")
                    }
                }
            }
        }
    }

    private func read(_ client: NWConnection, count: Int, then: @escaping (Data) -> Void) {
        client.receive(minimumIncompleteLength: count, maximumLength: count) { [weak self, weak client] data, _, _, error in
            guard let self, let client, self.peers[ObjectIdentifier(client)] != nil, self.active() else { return }
            guard error == nil, let data, data.count == count else { return self.drop(client) }
            then(data)
        }
    }

    private func receive(_ client: NWConnection, aad: String, expected: Int? = nil, then: @escaping (Data) -> Void) {
        read(client, count: 4) { [weak self, weak client] header in
            guard let self, let client else { return }
            let length = header.reduce(0) { ($0 << 8) | Int($1) }
            guard (29...65536).contains(length), expected == nil || expected == length else { return self.drop(client) }
            self.read(client, count: length) { [weak self, weak client] body in
                guard let self, let client else { return }
                guard let box = try? AES.GCM.SealedBox(combined: body),
                      let plain = try? AES.GCM.open(box, using: self.key, authenticating: Data(aad.utf8))
                else { return self.drop(client) }
                then(plain)
            }
        }
    }

    private func send(_ client: NWConnection, aad: String, data: Data, then: @escaping () -> Void) {
        guard (1...65508).contains(data.count),
              let body = try? AES.GCM.seal(data, using: key, authenticating: Data(aad.utf8)).combined
        else { return drop(client) }
        let header = withUnsafeBytes(of: UInt32(body.count).bigEndian) { Data($0) }
        client.send(content: header + body, completion: .contentProcessed { [weak self, weak client] error in
            guard let self, let client, self.active() else { return }
            guard error == nil else { return self.drop(client) }
            then()
        })
    }
}
