import Foundation
import CryptoKit
import CommonCrypto

enum PhoneReply {
    static func decode(_ envelope:[String:Any],code:String) -> [String:Any]? {
        let type="workshop-reply-v1"
        let digits=code.filter{!$0.isWhitespace && $0 != "-"}
        guard envelope["type"] as? String==type,digits.utf8.count==20,digits.utf8.allSatisfy({(48...57).contains($0)}),
              let salt=Data(base64Encoded:envelope["salt"] as? String ?? ""),salt.count==16,
              let iv=Data(base64Encoded:envelope["iv"] as? String ?? ""),iv.count==12,
              let box=Data(base64Encoded:envelope["box"] as? String ?? ""),(17...64000).contains(box.count)
        else{return nil}
        var bytes=[UInt8](repeating:0,count:32)
        let result=digits.withCString { password in
            salt.withUnsafeBytes { raw in
                CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2),password,20,raw.bindMemory(to:UInt8.self).baseAddress,16,
                    CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),600000,&bytes,32)
            }
        }
        guard result==kCCSuccess,let sealed=try? AES.GCM.SealedBox(combined:iv+box),
              let data=try? AES.GCM.open(sealed,using:SymmetricKey(data:bytes),authenticating:Data(type.utf8)),
              let obj=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any],obj["type"] as? String=="workshop-phone-v1"
        else{return nil}
        return obj
    }
}
