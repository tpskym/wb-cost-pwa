import AppKit
import CoreImage

enum AndroidProject {
    // Whitelist only the Android client. Never serialize the service account.
    static func parse(_ raw:Dict, project:String)->Dict? {
        guard raw["private_key"] == nil,raw["type"] as? String != "service_account",
              let info=raw["project_info"] as? Dict,info["project_id"] as? String==project,
              let number=info["project_number"] as? String,number.range(of:"^[0-9]{1,20}$",options:.regularExpression) != nil,
              let clients=raw["client"] as? [Dict] else{return nil}
        let package="ru.tpskym.workshop"
        for c in clients {
            guard let ci=c["client_info"] as? Dict,
                  (ci["android_client_info"] as? Dict)?["package_name"] as? String==package,
                  let app=ci["mobilesdk_app_id"] as? String,app.hasPrefix("1:"+number+":android:"),app.count<256,
                  let api=(c["api_key"] as? [Dict])?.first?["current_key"] as? String,!api.isEmpty,api.count<256 else{continue}
            let client:Dict=["client_info":["android_client_info":["package_name":package],"mobilesdk_app_id":app] as Dict,"api_key":[["current_key":api]]]
            return ["project_info":["project_id":project,"project_number":number],"client":[client]]
        }
        return nil
    }
    static func credentials(_ keys:Dict)->Dict {
        var result=keys.filter{["type","version","wbToken","ozonClient","ozonKey"].contains($0.key)}
        if let id=keys["adsId"] as? String,let secret=keys["adsSecret"] as? String,!id.isEmpty,!secret.isEmpty {
            result["ozonPerformance"]=["id":id,"secret":secret]
        }
        return result
    }
    static func image(_ text:String)->NSImage? {
        guard let filter=CIFilter(name:"CIQRCodeGenerator") else{return nil}
        filter.setValue(Data(text.utf8),forKey:"inputMessage")
        filter.setValue("M",forKey:"inputCorrectionLevel")
        guard let qr=filter.outputImage else{return nil}
        let white=CIImage(color:.white).cropped(to:qr.extent.insetBy(dx:-4,dy:-4))
        let scale=floor(280/white.extent.width)
        let result=qr.composited(over:white).transformed(by:CGAffineTransform(scaleX:scale,y:scale))
        guard let cg=CIContext().createCGImage(result,from:result.extent) else{return nil}
        return NSImage(cgImage:cg,size:result.extent.size)
    }
}
extension Server {
    func androidClient(_ project:String)->Dict? {
        let id="android-client-"+project
        if let stored=read(id),let client=AndroidProject.parse(stored,project:project){return client}
        let panel=NSOpenPanel()
        panel.title="Первое подключение по QR"
        panel.message="Выберите google-services.json для проекта "+project+". На подключённом телефоне откройте «Сервер на Mac» → «Поделиться настройками Firebase»."
        panel.allowedContentTypes=[.json];panel.canChooseDirectories=false
        guard panel.runModal() == .OK,let url=panel.url else{return nil}
        guard let data=try? Data(contentsOf:url),data.count<256000,
            let raw=try? JSONSerialization.jsonObject(with:data) as? Dict,
            let client=AndroidProject.parse(raw,project:project) else{
            status.stringValue="Нужен клиентский google-services.json для Мастерской из проекта "+project;return nil
        }
        guard store(id,client) else{status.stringValue="Не удалось сохранить настройки Firebase в Связке ключей";return nil}
        return client
    }
    @objc func cancelPairing(){pairing?.cancel()}
    @objc func startPairing(){
        guard pairing==nil,phones.count<5,let keys=entries["keys"],let project=entries["service"]?["project_id"] as? String else{
            status.stringValue="Сначала настройте доступы и ключ сервера Firebase";return
        }
        if entries["phone"]==nil {
            var q=query("phone");q[kSecReturnAttributes as String]=true
            guard SecItemCopyMatching(q as CFDictionary,nil)==errSecItemNotFound else{status.stringValue="Разрешите доступ к Связке ключей и перезапустите сервер";return}
        }
        guard let client=androidClient(project) else{return}
        let session=QRPair(),panel=NSPanel(contentRect:NSRect(x:0,y:0,width:500,height:466),styleMask:[.titled],backing:.buffered,defer:false)
        pairing=session;pairingPanel=panel;paintPhones()
        panel.title="Новый телефон · QR действует 5 минут"
        panel.sharingType = .none
        let view=panel.contentView!
        caption(view,"Подключите телефон к той же сети Wi-Fi",15,420,470,18,.semibold,28).alignment = .center
        let hint=caption(view,"Запускаем подключение…",10,390,480,13)
        hint.alignment = .center
        let image=NSImageView(frame:NSRect(x:110,y:97,width:280,height:280))
        image.imageScaling = .scaleNone;view.addSubview(image)
        caption(view,"QR открывает доступ к кабинетам. Не пересылайте его.",10,62,480,13).alignment = .center
        let cancel=NSButton(title:"Отмена",target:self,action:#selector(cancelPairing))
        cancel.frame=NSRect(x:175,y:14,width:150,height:34);cancel.keyEquivalent="\u{1b}";view.addSubview(cancel)
        win.beginSheet(panel)
        var label="Телефон "+String(phones.count+1)
        var problem:String?
        var saved=false
        session.start(ready:{text in
            guard let qr=AndroidProject.image(text) else{problem="Не удалось создать QR";self.cancelPairing();return}
            image.image=qr;hint.stringValue="В «Мастерской» на Android выберите подключение по QR."
        },approve:{code in
            image.image=nil;hint.stringValue="Подтвердите совпадение на двух экранах"
            let prompt=NSAlert()
            prompt.messageText="На телефоне тот же код?  "+code
            prompt.informativeText="Сверьте все символы. Только при совпадении разрешите передачу доступов WB, Ozon и настроек Firebase. Укажите имя телефона."
            let name=NSTextField(string:label);name.frame=NSRect(x:0,y:0,width:300,height:26)
            prompt.accessoryView=name;prompt.window.initialFirstResponder=name
            prompt.addButton(withTitle:"Отмена");prompt.addButton(withTitle:"Совпадает, подключить")
            guard prompt.runModal() == .alertSecondButtonReturn,self.pairing===session else{return nil}
            let text=name.stringValue.trimmingCharacters(in:.whitespacesAndNewlines)
            if !text.isEmpty{label=String(text.prefix(18))}
            hint.stringValue="Ждём ответ телефона…"
            let credentials=AndroidProject.credentials(keys)
            return try? JSONSerialization.data(withJSONObject:["credentials":credentials,"firebase":client,"created":Int64(Date().timeIntervalSince1970*1000)] as Dict)
        },register:{data in
            guard self.pairing===session,!saved,let raw=try? JSONSerialization.jsonObject(with:data) as? Dict,
                  let token=raw["token"] as? String,!token.isEmpty,raw["type"] as? String=="workshop-phone-v1",
                  self.phones.count<5 else{return false}
            guard !self.phones.contains(where:{$0["token"] as? String==token}) else{problem="Телефон уже есть в списке";return false}
            var phone=raw.filter{["type","project","account","key","token"].contains($0.key) && $0.value is String}
            phone["label"]=label;phone["since"]=Date().timeIntervalSince1970
            let record:Dict=["devices":self.phones+[phone]]
            var config=self.entries;config["phone"]=record
            guard self.validRegistration(config) else{problem="Проверьте кабинеты и проект Firebase";return false}
            guard store("phone",record) else{problem="Не удалось сохранить подключение в Связке ключей";return false}
            saved=true;self.entries["phone"]=record;self.refresh()
            if self.worker==nil{self.run(true,selected:self.phones.count-1)}else{self.queuedTests.append(token)}
            return true
        },finish:{message in
            guard self.pairing===session else{return}
            self.win.endSheet(panel);self.pairingPanel=nil;self.pairing=nil;self.paintPhones()
            self.status.stringValue=saved ? label+" добавлен. Проверьте тестовое уведомление." : (problem ?? message)
        })
    }
}
