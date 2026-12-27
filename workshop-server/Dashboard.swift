import AppKit

enum PollSchedule {
    static let moscow:Calendar = {
        var calendar=Calendar(identifier:.gregorian)
        calendar.timeZone=TimeZone(identifier:"Europe/Moscow")!
        return calendar
    }()
    static func next(after last:Date)->Date {
        let start=moscow.startOfDay(for:last)
        let morning=start.addingTimeInterval(7*3600)
        if last<morning{return min(last.addingTimeInterval(1200),morning)}
        let midnight=moscow.date(byAdding:.day,value:1,to:start)!
        let next=last.addingTimeInterval(120)
        return next<midnight ? next:last.addingTimeInterval(1200)
    }
    static func fresh(_ row:Record,at now:Date)->Bool {
        let deadline=next(after:row.time).addingTimeInterval(240)
        return now < (row.service=="firebase" ? max(deadline,row.time.addingTimeInterval(1440)):deadline)
    }
}

struct Record:Codable {
    let time:Date
    let service:String
    let ok:Bool
    let message:String
    var name:String {["wb":"WB","ozon":"Ozon","firebase":"Firebase","live":"Данные","relay":"Отчёты","archive":"Архив","server":"Сервер","phone0":"Телефон 1","phone1":"Телефон 2"][service] ?? "Сервер"}
    var stamp:String {Self.format.string(from:time)}
    static let format:DateFormatter={let f=DateFormatter();f.dateFormat="dd.MM   HH:mm:ss";return f}()
}
final class History {
    private let file:URL
    private(set) var rows:[Record]=[]
    init(_ dir:URL){
        file=dir.appendingPathComponent("checks.json")
        if let data=try? Data(contentsOf:file),let saved=try? JSONDecoder().decode([Record].self,from:data){
            rows=Array(saved.prefix(600))
        }
    }
    func append(_ batch:[Record]) throws {
        rows=Array((batch+rows).prefix(600))
        try FileManager.default.createDirectory(at:file.deletingLastPathComponent(),withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        try JSONEncoder().encode(rows).write(to:file,options:.atomic)
    }
    func latest(_ id:String)->Record? {rows.first{$0.service==id}}
}
@discardableResult func caption(_ parent:NSView,_ value:String,_ x:Int,_ y:Int,_ width:Int,_ size:CGFloat=13,_ weight:NSFont.Weight = .regular,_ height:Int=21)->NSTextField {
    let label=NSTextField(labelWithString:value)
    label.frame=NSRect(x:x,y:y,width:width,height:height)
    label.font = .systemFont(ofSize:size,weight:weight)
    label.lineBreakMode = .byTruncatingTail
    parent.addSubview(label)
    return label
}
final class Tile {
    let dot:NSTextField,summary:NSTextField,stamp:NSTextField
    init(_ parent:NSView,_ title:String,_ x:Int){
        let box=NSBox(frame:NSRect(x:x,y:322,width:222,height:110))
        box.boxType = .custom;box.cornerRadius=14;box.borderWidth=1
        box.borderColor = .separatorColor;box.fillColor = .controlBackgroundColor
        box.contentViewMargins = .zero
        parent.addSubview(box)
        let view=box.contentView!
        caption(view,title,15,72,160,17,.semibold,24)
        dot=caption(view,"●",184,73,25,17,.bold,24)
        summary=caption(view,"",15,40,193,14,.medium,23)
        stamp=caption(view,"",15,12,195,12)
        stamp.textColor = .secondaryLabelColor
    }
    func paint(_ row:Record?,configured:Bool){
        let fresh=row.map{PollSchedule.fresh($0,at:Date())} ?? false
        let color:NSColor = !configured || row==nil ? .secondaryLabelColor : !row!.ok ? .systemOrange : fresh ? .systemGreen:.secondaryLabelColor
        dot.textColor=color
        summary.stringValue = !configured ? "Нет подключения" : row==nil ? "Ожидает проверки" : !row!.ok ? (row!.message.contains("429") ? "Лимит запросов":"Ошибка проверки") : !fresh ? "Давно не проверялся" : row!.service=="firebase" ? (row!.message.hasPrefix("Тест") ? "Тест принят" : row!.message.hasPrefix("Принято") ? "Отправка принята":"API доступен") : "Заказы и выкупы · ОК"
        summary.toolTip=row?.message
        stamp.stringValue=configured ? row?.stamp ?? "Нет данных":"Откройте настройки"
    }
}
final class Dashboard {
    let history=History(folder)
    let home=NSView(frame:NSRect(x:0,y:86,width:736,height:444))
    let setup=NSView(frame:NSRect(x:0,y:86,width:736,height:444))
    let scroll=NSScrollView(frame:NSRect(x:24,y:8,width:688,height:245))
    let filter=NSButton(checkboxWithTitle:"Только ошибки",target:nil,action:nil)
    var tiles=[String:Tile]()
    var relayLabel:NSTextField!,storage:NSTextField!
    func paintStorage(_ dir:URL) {
        let path=dir.appendingPathComponent("archive-status.json")
        guard let data=try? Data(contentsOf:path),data.count<4096,
              let o=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any],
              let local=o["bytes"] as? Double,let cap=o["limit"] as? Double,cap>0,
              let cloud=o["cloudBytes"] as? Double,let maxCloud=o["cloudLimit"] as? Double,maxCloud>0
        else{return}
        let warning=local>=cap*0.7 || cloud>=maxCloud*0.7
        storage.textColor=warning ? .systemOrange:.secondaryLabelColor
        storage.stringValue=String(format:"%@Mac %.1f / %.0f МиБ   ·   Firebase ≈ %.1f / %.0f МиБ",
            warning ? "⚠ " : "",local/1048576,cap/1048576,cloud/1048576,maxCloud/1048576)
        storage.toolTip="Оценка архива и запаса для рабочих данных. Фактическое использование проекта смотрите в Firebase. Предупреждение при заполнении от 70%."
    }
    let selector=NSSegmentedControl(labels:["Состояние","Настройки"],trackingMode:.selectOne,target:nil,action:nil)
    func install(_ root:NSView){
        root.addSubview(home);root.addSubview(setup)
        selector.frame=NSRect(x:479,y:546,width:235,height:32);selector.selectedSegment=0
        selector.target=self;selector.action=#selector(change);root.addSubview(selector)
        for (i,pair) in [("wb","WB"),("ozon","Ozon"),("firebase","Firebase")].enumerated(){
            tiles[pair.0]=Tile(home,pair.1,24+i*233)
        }
        relayLabel=caption(home,"Отчёты · остановлены",24,295,250,13,.medium)
        storage=caption(home,"Архив · ожидает данных",279,295,430,12)
        storage.alignment = .right
        storage.textColor = .secondaryLabelColor
        caption(home,"Журнал проверок",24,263,360,17,.semibold,26)
        filter.frame=NSRect(x:570,y:264,width:146,height:24);filter.target=self;filter.action=#selector(draw)
        home.addSubview(filter)
        scroll.hasVerticalScroller=true;scroll.autohidesScrollers=true;scroll.drawsBackground=false
        home.addSubview(scroll)
        caption(setup,"Подключения",30,382,540,20,.semibold,30)
        caption(setup,"Телефон можно добавить без остановки сервера. Ключи хранятся в Связке ключей macOS.",30,350,662).textColor = .secondaryLabelColor
        caption(setup,"Пока Mac подключён к питанию, работающий сервер предотвращает сон.",30,51,665).textColor = .secondaryLabelColor
        caption(setup,"Закрытие окна оставит сервер в строке меню. Вернуться можно через колокольчик.",30,26,665).textColor = .secondaryLabelColor
        change();draw()
    }
    @objc func change(){setup.isHidden=selector.selectedSegment==0;home.isHidden = !setup.isHidden}
    final class List:NSView {override var isFlipped:Bool {true}}
    @objc func draw(){
        let view=List(frame:NSRect(x:0,y:0,width:668,height:250))
        let rows=history.rows.filter{filter.state != .on || !$0.ok}
        var y=0
        if rows.isEmpty{caption(view,filter.state == .on ? "Ошибок в журнале нет":"Здесь появятся результаты первой проверки",8,16,600).textColor = .secondaryLabelColor}
        for item in rows {
            let time=caption(view,item.stamp,5,y+11,134,12)
            time.font = .monospacedDigitSystemFont(ofSize:12,weight:.regular)
            time.textColor = .secondaryLabelColor
            let dot=caption(view,item.ok ? "✓":"!",141,y+9,20,15,.bold)
            dot.textColor=item.ok ? .systemGreen:.systemOrange
            caption(view,item.name,162,y+10,80,13,.semibold)
            let message=NSTextField(wrappingLabelWithString:item.message)
            message.font = .systemFont(ofSize:13);message.isSelectable=true
            let h=Int(ceil(message.cell!.cellSize(forBounds:NSRect(x:0,y:0,width:415,height:800)).height))
            message.frame=NSRect(x:245,y:y+10,width:415,height:h+2);view.addSubview(message)
            y+=max(39,h+22)
            let rule=NSBox(frame:NSRect(x:4,y:y-1,width:657,height:1));rule.boxType = .separator;view.addSubview(rule)
        }
        view.frame.size.height=CGFloat(max(y,250))
        let old=scroll.contentView.bounds.origin
        scroll.documentView=view
        if old.y>0{view.scroll(old)}
    }
}
