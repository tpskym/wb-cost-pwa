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
    var pairing:QRPair?
    var pairingPanel:NSPanel?
    var queuedTests=[String]()
    let addQR=NSButton()
    let power=NSButton(),test=NSButton()
    var entries=[String:Dict](), labels=[String:NSTextField]()
    var timer:Timer?, worker:Process?, awake:Process?, relay:Process?
    let names=["keys","service","phone"]
    func button(_ b:NSButton,_ title:String,_ x:Int,_ y:Int,_ w:Int,_ action:Selector){
        b.frame=NSRect(x:x,y:y,width:w,height:36)
        b.title=title;b.bezelStyle = .rounded;b.target=self;b.action=action
        win.contentView?.addSubview(b)
    }
    var phones:[Dict] {
        guard let item=entries["phone"] else{return []}
        return item["devices"] as? [Dict] ?? [item]
    }
    var ready:Bool {entries.count==3 && !phones.isEmpty}
    var phoneLabels=[NSTextField](),phoneStates=[NSTextField]()
    var phoneButtons=[[NSButton]]()
    func installPhones(){
        caption(ui.setup,"Телефоны",30,232,230,16,.semibold,24)
        button(addQR,"Подключить по QR…",477,226,224,#selector(startPairing))
        ui.setup.addSubview(addQR)
        for i in 0..<5 {
            let y=190-37*i
            phoneLabels.append(caption(ui.setup,"",30,y+7,155,14,.medium))
            phoneStates.append(caption(ui.setup,"",188,y+7,196,12))
            let buttons=[NSButton(),NSButton(),NSButton()]
            for (j,b) in buttons.enumerated(){
                b.tag=i
                button(b,["Добавить…","Тест","Удалить"][j],[383,509,593][j],y,[124,82,108][j],[#selector(importPhone(_:)),#selector(testPhone(_:)),#selector(removePhone(_:))][j])
                ui.setup.addSubview(b)
            }
            phoneButtons.append(buttons)
        }
    }
    func paintPhones(){
        for i in 0..<5 {
            let present=i<phones.count,buttons=phoneButtons[i]
            let name=present ? phones[i]["label"] as? String:nil
            phoneLabels[i].stringValue="№\(i+1)  "+(name ?? "Телефон \(i+1)")
            let label=phoneStates[i]
            label.textColor = .secondaryLabelColor
            label.stringValue=present ? "Ожидает проверки":"Не подключён"
            label.toolTip=nil
            if present,let row=ui.history.latest("phone"+String(i)),row.time.timeIntervalSince1970 >= (phones[i]["since"] as? Double ?? 0){
                label.stringValue=(row.ok ? "✓ ":"! ")+row.message
                label.toolTip=row.stamp+" · "+row.message
                if PollSchedule.fresh(row,at:Date()){label.textColor=row.ok ? .systemGreen:.systemOrange}
            }
            buttons[0].title=present ? "Заменить…":"Добавить…"
            buttons[0].isHidden=i>phones.count
            buttons[1].isHidden = !present
            buttons[2].isHidden = !present
            for b in buttons{b.isEnabled=worker==nil}
            buttons[1].isEnabled=ready && worker==nil
        }
        test.title=phones.count>2 ? "Тест на все" : (phones.count==2 ? "Тест на оба":"Тест на телефон")
        addQR.isEnabled=phones.count<5 && pairing==nil
    }
    func savePhones(_ list:[Dict]){
        let record:Dict=["devices":list]
        guard store("phone",record) else{status.stringValue="Не удалось сохранить телефоны в Связке ключей";return}
        entries["phone"]=record
        if list.isEmpty && timer != nil{toggle()}
        refresh()
        status.stringValue="Телефонов подключено: "+String(list.count)
        if ready && timer != nil {run(false)}
    }
    @objc func testPhone(_ button:NSButton){run(true,selected:button.tag)}
    @objc func removePhone(_ button:NSButton){
        let i=button.tag
        guard worker==nil,phones.indices.contains(i) else{return}
        let alert=NSAlert()
        alert.messageText="Отключить "+phoneLabels[i].stringValue+"?"
        alert.informativeText=phones.count==1 ? "Проверки остановятся до подключения телефона.":"Остальные телефоны продолжат получать уведомления."
        alert.addButton(withTitle:"Отмена");alert.addButton(withTitle:"Отключить")
        guard alert.runModal() == .alertSecondButtonReturn,worker==nil else{return}
        var list=phones
        list.remove(at:i)
        for index in i..<list.count{list[index]["since"]=Date().timeIntervalSince1970}
        savePhones(list)
    }
    @objc func importPhone(_ button:NSButton){
        let i=button.tag
        guard worker==nil,i<=phones.count else{return}
        guard entries["keys"] != nil,entries["service"] != nil else{status.stringValue="Сначала добавьте доступы и ключ Firebase";return}
        // Never overwrite an unreadable Keychain item after a denied permission.
        if entries["phone"]==nil {
            var q=query("phone")
            q[kSecReturnAttributes as String]=true
            guard SecItemCopyMatching(q as CFDictionary,nil)==errSecItemNotFound else{status.stringValue="Перезапустите сервер и разрешите доступ к Связке ключей";return}
        }
        let panel=NSOpenPanel()
        panel.title="Выберите workshop-phone.json с телефона №\(i+1)"
        panel.allowedContentTypes=[.json];panel.canChooseDirectories=false
        guard panel.runModal() == .OK,let url=panel.url else{return}
        let fields=["type","project","account","token","key"]
        guard let data=try? Data(contentsOf:url),data.count<128000,
              var obj=(try? JSONSerialization.jsonObject(with:data)) as? Dict else{status.stringValue="Не удалось прочитать файл";return}
        if obj["type"] as? String=="workshop-reply-v1" {
            let alert=NSAlert()
            alert.messageText="Открыть ответ телефона"
            alert.informativeText="Введите тот же код из 20 цифр, что и на телефоне."
            let code=NSSecureTextField(frame:NSRect(x:0,y:0,width:300,height:26))
            alert.accessoryView=code;alert.window.initialFirstResponder=code
            alert.addButton(withTitle:"Проверить");alert.addButton(withTitle:"Отмена")
            guard alert.runModal() == .alertFirstButtonReturn else{return}
            guard let opened=PhoneReply.decode(obj,code:code.stringValue) else{
                status.stringValue="Неверный код или повреждённый ответ. Подключения не изменены.";return
            }
            obj=opened
        }
        guard fields.allSatisfy({!(obj[$0] as? String ?? "").isEmpty}),obj["type"] as? String=="workshop-phone-v1"
        else{status.stringValue="Нужен ответ workshop-phone.json с телефона";return}
        var phone=obj.filter{fields.contains($0.key)}
        var list=phones
        let replacing=i<list.count
        if list.indices.contains(where:{$0 != i && list[$0]["token"] as? String == phone["token"] as? String}){
            status.stringValue="Этот телефон уже подключён. Для обновления выберите «Заменить» в его строке.";return
        }
        let prompt=NSAlert()
        prompt.messageText=replacing ? "Заменить "+phoneLabels[i].stringValue+"?":"Добавить телефон №\(i+1)?"
        prompt.informativeText="Название телефона на этом Mac"
        let field=NSTextField(frame:NSRect(x:0,y:0,width:270,height:26))
        field.stringValue=(replacing ? list[i]["label"] as? String:nil) ?? "Телефон \(i+1)"
        prompt.accessoryView=field;prompt.window.initialFirstResponder=field
        prompt.addButton(withTitle:replacing ? "Заменить":"Добавить");prompt.addButton(withTitle:"Отмена")
        guard prompt.runModal() == .alertFirstButtonReturn else{return}
        guard worker==nil else{status.stringValue="Дождитесь окончания проверки и повторите";return}
        let title=field.stringValue.trimmingCharacters(in:.whitespacesAndNewlines)
        phone["label"]=title.isEmpty ? "Телефон \(i+1)":String(title.prefix(18))
        phone["since"]=Date().timeIntervalSince1970
        if replacing{list[i]=phone}else{list.append(phone)}
        var config:Dict=entries
        config["phone"]=["devices":list]
        guard validRegistration(config) else{status.stringValue="Проверьте проект Firebase и кабинеты WB и Ozon. Телефоны не изменены.";return}
        savePhones(list)
    }
    func validRegistration(_ config:Dict)->Bool {
        let p=Process(),input=Pipe()
        p.executableURL=URL(fileURLWithPath:"/opt/homebrew/bin/node")
        p.arguments=[Bundle.main.path(forResource:"server",ofType:"mjs")!,"validate"]
        p.environment=["PATH":"/usr/bin:/bin"]
        p.standardInput=input;p.standardOutput=FileHandle.nullDevice;p.standardError=FileHandle.nullDevice
        do{
            let data=try JSONSerialization.data(withJSONObject:config)
            try p.run()
            try input.fileHandleForWriting.write(contentsOf:data);try input.fileHandleForWriting.close()
            p.waitUntilExit()
            return p.terminationStatus==0
        }catch{if p.isRunning{p.terminate()};return false}
    }
    func applicationDidFinishLaunching(_ note:Notification){
        win.title="Мастерская · Сервер";win.center();win.isReleasedWhenClosed=false
        icon.button?.target=self;icon.button?.action=#selector(show)
        let root=win.contentView!
        headline=caption(root,"Заказы и выкупы",24,548,420,22,.semibold,31)
        caption(root,"FBS и Ozon · 2 мин, FBW и выкупы WB · 10 мин, ночью · 20 мин",25,526,414,13).textColor = .secondaryLabelColor
        ui.install(root)
        for (i,key) in names.enumerated(){
            let y=316-i*45
            entries[key]=read(key)
            if key=="phone"{continue}
            caption(ui.setup,["Доступы WB и Ozon","Ключ сервера Firebase"][i],30,y+7,230,14,.medium)
            labels[key]=caption(ui.setup,"",282,y+7,160)
            let b=NSButton();b.tag=i
            button(b,i==0 ? "Вставить":"Выбрать файл…",488,y,213,#selector(load(_:)))
            ui.setup.addSubview(b)
        }
        installPhones()
        let login=NSButton(checkboxWithTitle:"Открывать при входе в macOS",target:self,action:#selector(auto(_:)))
        login.state=SMAppService.mainApp.status == .enabled ? .on:.off
        login.frame=NSRect(x:30,y:4,width:460,height:28);ui.setup.addSubview(login)
        status.frame=NSRect(x:26,y:53,width:684,height:25)
        status.font=NSFont.systemFont(ofSize:13);root.addSubview(status)
        button(power,"Запустить",18,11,166,#selector(toggle))
        button(test,"Тест на телефон",187,11,176,#selector(probe))
        button(NSButton(),"Завершить",568,11,149,#selector(quit))
        if !ready{ui.selector.selectedSegment=1;ui.change()}
        refresh()
        Timer.scheduledTimer(withTimeInterval:30,repeats:true){[weak self] _ in self?.paint()}
        if ready && UserDefaults.standard.bool(forKey:"running"){toggle()}else{show()}
    }
    func paint(){
        ui.paintStorage(folder)
        paintPhones()
        for (key,tile) in ui.tiles{
            let field=key=="wb" ? "wbToken":"ozonClient"
            let configured=key=="firebase" ? entries["service"] != nil && !phones.isEmpty : !(entries["keys"]?[field] as? String ?? "").isEmpty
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
        while !queuedTests.isEmpty {
            let token=queuedTests.removeFirst()
            if let i=phones.firstIndex(where:{$0["token"] as? String==token}){run(true,selected:i);return}
        }
        if pending && timer != nil{pending=false;run(false)}
    }
    func refresh(){
        paint()
        headline.stringValue = timer==nil ? "Сервер остановлен":"Сервер работает"
        for key in names {
            labels[key]?.stringValue=entries[key]==nil ? "Не добавлено":"Сохранено"
            labels[key]?.textColor=entries[key]==nil ? .secondaryLabelColor:.systemGreen
            if key=="keys",let keys=entries[key]{
                labels[key]?.stringValue=keys["adsId"]==nil ? "Без Performance":"С Performance"
                labels[key]?.toolTip="Для отчётов Ozon Performance вставьте набор ключей с рекламными доступами из Мастерской."
            }
        }
        icon.button?.image=NSImage(systemSymbolName:timer==nil ? "bell.slash":"bell.badge",accessibilityDescription:"Сервер Мастерской")
        power.title=timer==nil ? "Запустить":"Остановить"
        power.isEnabled=ready;test.isEnabled=ready && worker==nil
        if !ready{status.stringValue="Добавьте недостающие доступы в настройках."}
        else if timer==nil && worker==nil{status.stringValue="Готов к запуску"}
    }
    @objc func show(){NSApp.activate(ignoringOtherApps:true);win.makeKeyAndOrderFront(nil)}
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool)->Bool{show();return true}
    func application(_ app:NSApplication,open urls:[URL]){
        guard urls.contains(where:{["workshop-server://open","workshop-server://pair"].contains($0.absoluteString)}) else{return}
        show()
        guard pairing==nil else{return}
        if urls.contains(where:{$0.absoluteString=="workshop-server://pair"}){
            ui.selector.selectedSegment=1;ui.change()
            if phones.count>=5{status.stringValue="Уже подключены пять телефонов. Для обновления выберите «Заменить».";return}
            guard worker==nil else{status.stringValue="После завершения проверки нажмите «Добавить» в свободной строке.";return}
            if phoneButtons.indices.contains(phones.count) && NSApp.modalWindow==nil{importPhone(phoneButtons[phones.count][0])}
        }
    }
    @objc func auto(_ button:NSButton){
        do{
            if button.state == .on{try SMAppService.mainApp.register()}else{try SMAppService.mainApp.unregister()}
            if SMAppService.mainApp.status == .requiresApproval{SMAppService.openSystemSettingsLoginItems()}
        }catch{status.stringValue="Проверьте объекты входа в настройках macOS"}
        button.state=SMAppService.mainApp.status == .enabled ? .on:.off
    }
    @objc func load(_ button:NSButton){
        guard timer==nil && worker==nil else{status.stringValue="Сначала остановите проверку";return}
        guard button.tag==0 || button.tag==1 else{return}
        let key=names[button.tag]
        let data:Data?
        if key=="keys"{data=NSPasteboard.general.string(forType:.string)?.data(using:.utf8)}
        else{
            let panel=NSOpenPanel();panel.allowedContentTypes=[.json];panel.canChooseDirectories=false
            guard panel.runModal() == .OK,let url=panel.url else{return}
            data=try? Data(contentsOf:url)
        }
        guard let d=data,d.count<128000,let obj=(try? JSONSerialization.jsonObject(with:d)) as? Dict,
              obj["type"] as? String == ["workshop-api-credentials","service_account"][button.tag]
        else{status.stringValue="Неверный формат. Проверьте выбранный источник.";return}
        let fields=[["type","version","wbToken","ozonClient","ozonKey"],["type","project_id","client_email","private_key"]][button.tag]
        var filtered=obj.filter{fields.contains($0.key)}
        guard filtered.count==fields.count else{status.stringValue="Неполный набор ключей";return}
        if key=="keys",obj["ozonPerformance"] != nil {
            guard let perf=obj["ozonPerformance"] as? Dict,
                  let id=perf["id"] as? String,let secret=perf["secret"] as? String,
                  [id,secret].allSatisfy({ !$0.isEmpty && $0.count<=2048 && $0.rangeOfCharacter(from:.whitespacesAndNewlines)==nil })
            else{status.stringValue="Проверьте доступы Ozon Performance";return}
            filtered["adsId"]=id;filtered["adsSecret"]=secret
        }
        guard store(key,filtered) else{status.stringValue="Не удалось сохранить. Проверьте данные и Связку ключей.";return}
        entries[key]=filtered;refresh()
    }
    @objc func quit(){NSApp.terminate(nil)}
    func applicationWillTerminate(_ note:Notification){stop()}
    func stop(){
        queuedTests.removeAll();pending=false;timer?.invalidate();timer=nil
        if let p=worker,p.isRunning{p.terminate()};worker=nil
        if let p=awake,p.isRunning{p.terminate()};awake=nil
        if let p=relay,p.isRunning{p.terminate()};relay=nil
        ui.relayLabel?.stringValue="Отчёты · остановлены"
        ui.relayLabel?.textColor = .secondaryLabelColor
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
            // Give the fast worker time to persist the recovery window before
            // the first scheduled report pass. The report worker is independent.
            DispatchQueue.main.asyncAfter(deadline:.now()+2){[weak self] in self?.startRelay()}
        }
        UserDefaults.standard.set(timer != nil,forKey:"running")
    }
    func relayStatus(_ code:String){
        let texts=["scanning":"Восстановление · Firebase","partialAds":"Частично · нет Performance","performance":"Нет ключей Performance","partial":"Отчёты · частично","busy":"Отчёты · загрузка…","ready":"Отчёты · обновлены","budget":"Отчёты · дневной предел",
            "limited":"Отчёты · лимит запросов","offline":"Отчёты · ошибка выгрузки",
            "denied":"Отчёты · проверьте доступ","retry":"Отчёты · перезапуск"]
        guard let text=texts[code] else{return}
        let ok=code=="ready" || code=="scanning"
        ui.relayLabel.stringValue=text
        ui.relayLabel.toolTip = (code=="performance" || code=="partialAds") ? "В Мастерской нажмите «Поделиться токенами · копировать». Остановите сервер, вставьте доступы в «Настройках» и запустите снова. Другие отчёты обновляются независимо.":nil
        ui.relayLabel.textColor=ok ? .systemGreen:.systemOrange
        if code=="busy"{ui.relayLabel.textColor = .secondaryLabelColor;return}
        let last=ui.history.latest("relay")
        if last?.message != text || Date().timeIntervalSince(last?.time ?? .distantPast)>900 {
            log([Record(time:Date(),service:"relay",ok:ok,message:text)])
        }
    }
    func startRelay(){
        guard relay==nil,timer != nil,ready else{return}
        let p=Process(),input=Pipe(),output=Pipe()
        p.executableURL=URL(fileURLWithPath:"/opt/homebrew/bin/node")
        p.arguments=[Bundle.main.path(forResource:"server",ofType:"mjs")!,"relay"]
        p.environment=["HOME":NSHomeDirectory(),"PATH":"/usr/bin:/bin"]
        p.currentDirectoryURL=folder
        p.standardInput=input;p.standardOutput=output;p.standardError=FileHandle.nullDevice
        // Only fixed status codes pass from Node into the user interface.
        output.fileHandleForReading.readabilityHandler={ [weak self,weak p] handle in
            let data=handle.availableData
            if data.isEmpty{handle.readabilityHandler=nil;return}
            let lines=String(decoding:data,as:UTF8.self).split(separator:"\n").map(String.init)
            DispatchQueue.main.async{ [weak self,weak p] in
                guard let self=self,let p=p,self.relay===p else{return}
                for line in lines{self.relayStatus(line)}
            }
        }
        p.terminationHandler={ [weak self] task in
            output.fileHandleForReading.readabilityHandler=nil
            DispatchQueue.main.async{ [weak self] in
                guard let self=self,self.relay===task else{return}
                self.relay=nil
                self.restartRelay()
            }
        }
        do{
            try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
            let data=try JSONSerialization.data(withJSONObject:entries)
            try p.run();relay=p
            ui.relayLabel.stringValue="Отчёты · загрузка…"
            ui.relayLabel.textColor = .secondaryLabelColor
            try input.fileHandleForWriting.write(contentsOf:data);try input.fileHandleForWriting.close()
        }catch{
            if p.isRunning{p.terminate()}
            relay=nil
            output.fileHandleForReading.readabilityHandler=nil
            restartRelay()
        }
    }
    func restartRelay(){
        guard timer != nil else{return}
        relayStatus("retry")
        DispatchQueue.main.asyncAfter(deadline:.now()+30){[weak self] in self?.startRelay()}
    }
    @objc func probe(){run(true)}
    func run(_ sample:Bool,selected:Int?=nil){
        guard worker==nil else{if !sample{pending=true};return}
        guard ready else{return}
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
            if let selected=selected{config["selected"]=selected}
            let last=ui.history.latest("firebase")
            config["verify"]=phones.indices.contains{(ui.history.latest("phone"+String($0))?.time.timeIntervalSince1970 ?? 0) <= (phones[$0]["since"] as? Double ?? 0)} || last?.ok != true || Date().timeIntervalSince(last?.time ?? .distantPast)>900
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
