import AppKit
import CoreImage
let project="demo-12345"
let c:Dict=["client_info":["android_client_info":["package_name":"ru.tpskym.workshop"],"mobilesdk_app_id":"1:123:android:abc"] as Dict,"api_key":[["current_key":"example"]],"unneeded":"excluded"]
var raw:Dict=["client":[c],"project_info":["project_id":project,"project_number":"123"]]
let safe=AndroidProject.parse(raw,project:project)!
precondition((safe["client"] as! [Dict])[0]["unneeded"] == nil)
precondition(AndroidProject.parse(raw,project:"other")==nil)
raw["private_key"]="forbidden"
precondition(AndroidProject.parse(raw,project:project)==nil)
let keys=AndroidProject.credentials(["adsId":"demo","adsSecret":"synthetic","other":"excluded","wbToken":"fixture"])
precondition(keys.count==2 && (keys["ozonPerformance"] as? [String:String])==["id":"demo","secret":"synthetic"])
let text="workshop-pair-v1|192.168.10.125|50555|"+Data(repeating:1,count:32).base64EncodedString()
let image=AndroidProject.image(text)!
let detector=CIDetector(ofType:CIDetectorTypeQRCode,context:nil,options:[CIDetectorAccuracy:CIDetectorAccuracyHigh])!
let result=detector.features(in:CIImage(data:image.tiffRepresentation!)!).first as? CIQRCodeFeature
precondition(result?.messageString==text)
print("PASS client project whitelist, Performance mapping, QR roundtrip")
