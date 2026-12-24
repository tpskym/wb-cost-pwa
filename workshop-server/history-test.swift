import Foundation
@main struct HistoryTest {
    static func main() throws {
        let iso=ISO8601DateFormatter()
        func time(_ t:String)->Date {iso.date(from:"2026-12-"+t+"+03:00")!}
        for (start,end) in [
            ("24T23:57:30","24T23:59:30"),("24T23:58:00","25T00:18:00"),
            ("24T23:59:30","25T00:19:30"),("25T00:00:00","25T00:20:00"),
            ("25T06:35:10","25T06:55:10"),("25T06:59:59","25T07:00:00"),
            ("25T07:00:00","25T07:02:00"),("25T14:00:00","25T14:02:00")] {
            precondition(PollSchedule.next(after:time(start))==time(end))
        }
        let night=Record(time:time("25T02:00:00"),service:"wb",ok:true,message:"OK")
        precondition(PollSchedule.fresh(night,at:time("25T02:19:59")))
        precondition(!PollSchedule.fresh(night,at:time("25T02:25:00")))
        print("PASS · МСК 2/20 минут, полночь, 07:00, индикаторы")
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
