import AppKit
import ImageIO

// A short-lived child process decodes untrusted CDN images without reading Keychain.
if CommandLine.arguments.dropFirst().first=="--preview" {
    let source=FileHandle.standardInput.readDataToEndOfFile()
    guard source.count<=4*1024*1024,
          let input=CGImageSourceCreateWithData(source as CFData,nil) else {exit(1)}
    for size in [96,72,56,40] {
        let options:[CFString:Any]=[kCGImageSourceCreateThumbnailFromImageAlways:true,
            kCGImageSourceCreateThumbnailWithTransform:true,kCGImageSourceThumbnailMaxPixelSize:size]
        guard let image=CGImageSourceCreateThumbnailAtIndex(input,0,options as CFDictionary) else {exit(1)}
        for quality in [0.55,0.32,0.18] {
            let buffer=NSMutableData()
            guard let target=CGImageDestinationCreateWithData(buffer,"public.jpeg" as CFString,1,nil) else {exit(1)}
            CGImageDestinationAddImage(target,image,[kCGImageDestinationLossyCompressionQuality:quality] as CFDictionary)
            if CGImageDestinationFinalize(target),buffer.length<=1340 {
                FileHandle.standardOutput.write(buffer as Data)
                exit(0)
            }
        }
    }
    exit(1)
}
import Security
import ServiceManagement

typealias Dict = [String:Any]
let bundle = "ru.tpskym.workshop.server"
let folder = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/WorkshopServer")
func query(_ name:String)->Dict {
    [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:bundle,kSecAttrAccount as String:name]
}
func read(_ name:String)->Dict? {
    var q=query(name), item:CFTypeRef?
    q[kSecReturnData as String]=true
    guard SecItemCopyMatching(q as CFDictionary,&item)==errSecSuccess,let d=item as? Data else{return nil}
    return (try? JSONSerialization.jsonObject(with:d)) as? Dict
}
func store(_ name:String,_ value:Dict)->Bool {
    guard let data=try? JSONSerialization.data(withJSONObject:value) else{return false}
    let q=query(name), attrs:Dict=[kSecValueData as String:data]
    let status=SecItemUpdate(q as CFDictionary,attrs as CFDictionary)
    if status==errSecItemNotFound {
        return SecItemAdd(q.merging(attrs){_,b in b} as CFDictionary,nil)==errSecSuccess
    }
    return status==errSecSuccess
}
final class Server:NSObject,NSApplicationDelegate {
    let win=NSWindow(contentRect:NSRect(x:0,y:0,width:736,height:598),styleMask:[.titled,.closable,.miniaturizable],backing:.buffered,defer:false)
    let icon=NSStatusBar.system.statusItem(withLength:NSStatusItem.squareLength)
    let status=NSTextField(wrappingLabelWithString:"")
    let ui=Dashboard()
    var headline:NSTextField!
    var pending=false
    let power=NSButton(),test=NSButton()
    var entries=[String:Dict](), labels=[String:NSTextField]()
    var timer:Timer?, worker:Process?, awake:Process?
    let names=["keys","service","phone"]
    func button(_ b:NSButton,_ title:String,_ x:Int,_ y:Int,_ w:Int,_ action:Selector){
        b.frame=NSRect(x:x,y:y,width:w,height:36)
        b.title=title;b.bezelStyle = .rounded;b.target=self;b.action=action
        win.contentView?.addSubview(b)
    }
    func applicationDidFinishLaunching(_ note:Notification){
        win.title="Мастерская · Сервер";win.center();win.isReleasedWhenClosed=false
        icon.button?.target=self;icon.button?.action=#selector(show)
        let root=win.contentView!
        headline=caption(root,"Заказы и выкупы",24,548,420,22,.semibold,31)
        caption(root,"07:00–23:59 МСК · каждые 2 мин, ночью · каждые 20 мин",25,526,414,13).textColor = .secondaryLabelColor
        ui.install(root)
        for (i,key) in names.enumerated(){
            let y=285-i*54
            entries[key]=read(key)
            caption(ui.setup,["Доступы WB и Ozon","Ключ сервера Firebase","Файл телефона"][i],30,y+7,230,14,.medium)
            labels[key]=caption(ui.setup,"",282,y+7,160)
            let b=NSButton();b.tag=i
            button(b,i==0 ? "Вставить":"Выбрать файл…",488,y,213,#selector(load(_:)))
            ui.setup.addSubview(b)
        }
        let login=NSButton(checkboxWithTitle:"Открывать при входе в macOS",target:self,action:#selector(auto(_:)))
        login.state=SMAppService.mainApp.status == .enabled ? .on:.off
        login.frame=NSRect(x:30,y:129,width:460,height:28);ui.setup.addSubview(login)
        status.frame=NSRect(x:26,y:53,width:684,height:25)
        status.font=NSFont.systemFont(ofSize:13);root.addSubview(status)
        button(power,"Запустить",18,11,166,#selector(toggle))
        button(test,"Тест на телефон",187,11,176,#selector(probe))
        button(NSButton(),"Завершить",568,11,149,#selector(quit))
        if entries.count<3{ui.selector.selectedSegment=1;ui.change()}
        refresh()
        Timer.scheduledTimer(withTimeInterval:30,repeats:true){[weak self] _ in self?.paint()}
        if entries.count==3 && UserDefaults.standard.bool(forKey:"running"){toggle()}else{show()}
    }
    func paint(){
        for (key,tile) in ui.tiles{
            let field=key=="wb" ? "wbToken":"ozonClient"
            let configured=key=="firebase" ? entries["service"] != nil && entries["phone"] != nil : !(entries["keys"]?[field] as? String ?? "").isEmpty
            tile.paint(ui.history.latest(key),configured:configured)
        }
    }
    func log(_ records:[Record]){
        do{try ui.history.append(records)}
        catch{status.stringValue="Не удалось записать журнал на диск"}
        ui.draw();paint()
    }
    func complete(_ data:Data,sample:Bool){
        let obj=(try? JSONSerialization.jsonObject(with:data)) as? Dict
        var rows=((obj?["results"] as? [Dict]) ?? []).compactMap{entry -> Record? in
            guard let service=entry["service"] as? String,let ok=entry["ok"] as? Bool,let message=entry["message"] as? String else{return nil}
            return Record(time:Date(),service:service,ok:ok,message:message)
        }
        if rows.isEmpty{rows=[Record(time:Date(),service:"server",ok:false,message:"Проверка прервана или превышено время ожидания")]}
        let failed=rows.contains{!$0.ok}
        let sent=obj?["sent"] as? Int ?? 0
        status.stringValue=sample ? rows.first!.message : (failed ? "Есть ошибки · подробности в журнале":"Проверка завершена")+"   ·   Принято Firebase: "+String(sent)
        log(rows)
        if pending && timer != nil{pending=false;run(false)}
    }
    func refresh(){
        paint()
        headline.stringValue = timer==nil ? "Сервер остановлен":"Сервер работает"
        for key in names {
            labels[key]?.stringValue=entries[key]==nil ? "Не добавлено":"Сохранено"
            labels[key]?.textColor=entries[key]==nil ? .secondaryLabelColor:.systemGreen
        }
        icon.button?.image=NSImage(systemSymbolName:timer==nil ? "bell.slash":"bell.badge",accessibilityDescription:"Сервер Мастерской")
        power.title=timer==nil ? "Запустить":"Остановить"
        power.isEnabled=entries.count==3;test.isEnabled=entries.count==3 && worker==nil
        if entries.count<3{status.stringValue="Добавьте недостающие доступы в настройках."}
        else if timer==nil && worker==nil{status.stringValue="Готов к запуску"}
    }
    @objc func show(){NSApp.activate(ignoringOtherApps:true);win.makeKeyAndOrderFront(nil)}
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool)->Bool{show();return true}
    func application(_ app:NSApplication,open urls:[URL]){if urls.contains(where:{$0.absoluteString=="workshop-server://open"}){show()}}
    @objc func auto(_ button:NSButton){
        do{
            if button.state == .on{try SMAppService.mainApp.register()}else{try SMAppService.mainApp.unregister()}
            if SMAppService.mainApp.status == .requiresApproval{SMAppService.openSystemSettingsLoginItems()}
        }catch{status.stringValue="Проверьте объекты входа в настройках macOS"}
        button.state=SMAppService.mainApp.status == .enabled ? .on:.off
    }
    @objc func load(_ button:NSButton){
        guard timer==nil && worker==nil else{status.stringValue="Сначала остановите проверку";return}
        let key=names[button.tag]
        let data:Data?
        if key=="keys"{data=NSPasteboard.general.string(forType:.string)?.data(using:.utf8)}
        else{
            let panel=NSOpenPanel();panel.allowedContentTypes=[.json];panel.canChooseDirectories=false
            guard panel.runModal() == .OK,let url=panel.url else{return}
            data=try? Data(contentsOf:url)
        }
        guard let d=data,d.count<128000,let obj=(try? JSONSerialization.jsonObject(with:d)) as? Dict,
              obj["type"] as? String == ["workshop-api-credentials","service_account","workshop-phone-v1"][button.tag]
        else{status.stringValue="Неверный формат. Проверьте выбранный источник.";return}
        let fields=[["type","version","wbToken","ozonClient","ozonKey"],["type","project_id","client_email","private_key"],["type","project","account","token","key"]][button.tag]
        let filtered=obj.filter{fields.contains($0.key)}
        guard filtered.count==fields.count,store(key,filtered) else{status.stringValue="Не удалось сохранить. Проверьте данные и Связку ключей.";return}
        entries[key]=filtered;refresh()
    }
    @objc func quit(){NSApp.terminate(nil)}
    func applicationWillTerminate(_ note:Notification){stop()}
    func stop(){
        pending=false;timer?.invalidate();timer=nil
        if let p=worker,p.isRunning{p.terminate()};worker=nil
        if let p=awake,p.isRunning{p.terminate()};awake=nil
    }
    func schedule(){
        timer?.invalidate()
        let next=PollSchedule.next(after:Date())
        let alarm=Timer(fire:next,interval:0,repeats:false){[weak self] _ in
            guard let self=self,self.timer != nil else{return}
            self.schedule()
            self.run(false)
        }
        timer=alarm
        RunLoop.main.add(alarm,forMode:.common)
    }
    @objc func toggle(){
        if timer != nil{stop();refresh();status.stringValue="Сервер остановлен"}
        else{
            schedule()
            let p=Process();p.executableURL=URL(fileURLWithPath:"/usr/bin/caffeinate")
            p.arguments=["-s","-w",String(ProcessInfo.processInfo.processIdentifier)]
            try? p.run();awake=p
            run(false)
        }
        UserDefaults.standard.set(timer != nil,forKey:"running")
    }
    @objc func probe(){run(true)}
    func run(_ sample:Bool){
        guard worker==nil else{if !sample{pending=true};return}
        guard entries.count==3 else{return}
        let p=Process(),input=Pipe(),output=Pipe()
        p.executableURL=URL(fileURLWithPath:"/opt/homebrew/bin/node")
        p.arguments=[Bundle.main.path(forResource:"server",ofType:"mjs")!,sample ? "test":"check"]
        p.environment=["WORKSHOP_PREVIEW":Bundle.main.executablePath!,"HOME":NSHomeDirectory(),"PATH":"/usr/bin:/bin"]
        p.currentDirectoryURL=folder
        p.standardInput=input;p.standardOutput=output;p.standardError=FileHandle.nullDevice
        p.terminationHandler={task in
            let data=output.fileHandleForReading.readDataToEndOfFile()
            DispatchQueue.main.async{
                guard self.worker===task else{return}
                self.worker=nil;self.refresh()
                self.complete(data,sample:sample)
            }
        }
        do{
            try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
            var config:Dict=entries
            let last=ui.history.latest("firebase")
            config["verify"]=last?.ok != true || Date().timeIntervalSince(last?.time ?? .distantPast)>900
            let data=try JSONSerialization.data(withJSONObject:config)
            try p.run();worker=p;refresh()
            status.stringValue=sample ? "Отправляю тест…":"Проверяю площадки…"
            try input.fileHandleForWriting.write(contentsOf:data);try input.fileHandleForWriting.close()
            DispatchQueue.main.asyncAfter(deadline:.now()+300){[weak p] in if let p=p,p.isRunning{p.terminate()}}
        }catch{stop();refresh();status.stringValue="Не удалось запустить Node или открыть локальную папку."}
    }
}
let app=NSApplication.shared
let delegate=Server()
app.delegate=delegate
app.setActivationPolicy(.accessory)
app.run()
