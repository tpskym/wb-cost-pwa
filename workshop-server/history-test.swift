import Foundation
@main struct HistoryTest {
    static func main() throws {
        let dir=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer {try? FileManager.default.removeItem(at:dir)}
        let store=History(dir)
        let fake=Record(time:Date(),service:"wb",ok:false,message:"HTTP 429")
        try store.append(Array(repeating:fake,count:610))
        try store.append([Record(time:Date(),service:"ozon",ok:true,message:"OK")])
        try store.append([Record(time:Date(),service:"firebase",ok:true,message:"Тест")])
        let copy=History(dir)
        precondition(copy.rows.count==600 && copy.latest("wb")?.message=="HTTP 429")
        precondition(copy.latest("ozon")?.ok==true && copy.latest("firebase")?.message=="Тест")
        print("PASS · 600 записей, результат теста отдельно от площадок, чтение после перезапуска")
    }
}
let folder=FileManager.default.temporaryDirectory
