import Foundation
import Security
import CryptoKit

enum SecureStoreError: Error { case keychain(OSStatus), invalidData, authenticationFailed }

enum SecureStore {
    static let service = "cn.hospital.residentview.mobile"
    static func save(_ data: Data, account: String) throws {
        let query: [String:Any] = [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:service,kSecAttrAccount as String:account]
        SecItemDelete(query as CFDictionary)
        var insert=query;insert[kSecValueData as String]=data;insert[kSecAttrAccessible as String]=kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        let status=SecItemAdd(insert as CFDictionary,nil);guard status==errSecSuccess else{throw SecureStoreError.keychain(status)}
    }
    static func load(_ account: String) throws -> Data? {
        let query:[String:Any]=[kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:service,kSecAttrAccount as String:account,kSecReturnData as String:true,kSecMatchLimit as String:kSecMatchLimitOne]
        var item:CFTypeRef?;let status=SecItemCopyMatching(query as CFDictionary,&item);if status==errSecItemNotFound{return nil};guard status==errSecSuccess,let data=item as? Data else{throw SecureStoreError.keychain(status)};return data
    }
    static func deleteAll(){let query:[String:Any]=[kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:service];SecItemDelete(query as CFDictionary)}
}

struct StoredSession: Codable {
    let relayURL: URL
    let deviceId: String
    var accessToken: String
    var refreshToken: String
    var tokenExpiresAt: Date
    let keyVersion: Int
}

enum PayloadCrypto {
    static func key(from base64:String)throws->SymmetricKey{guard let data=Data(base64Encoded:base64),data.count==32 else{throw SecureStoreError.invalidData};return SymmetricKey(data:data)}
    static func decrypt<T:Decodable>(_ envelope:EncryptedEnvelope,key:SymmetricKey,as type:T.Type)throws->T{
        guard let nonceData=Data(base64Encoded:envelope.nonce),let ciphertext=Data(base64Encoded:envelope.ciphertext),let tag=Data(base64Encoded:envelope.authenticationTag)else{throw SecureStoreError.invalidData};let box=try AES.GCM.SealedBox(nonce:AES.GCM.Nonce(data:nonceData),ciphertext:ciphertext,tag:tag);let clear=try AES.GCM.open(box,using:key);guard SHA256.hash(data:clear).map({String(format:"%02x",$0)}).joined()==envelope.contentHash else{throw SecureStoreError.invalidData};return try JSONCoding.decoder.decode(T.self,from:clear)
    }
    static func encrypt<T:Encodable>(_ value:T,key:SymmetricKey,keyVersion:Int)throws->EncryptedEnvelope{let clear=try JSONCoding.encoder.encode(value);let sealed=try AES.GCM.seal(clear,using:key);return .init(protocolVersion:1,cryptoVersion:1,keyVersion:keyVersion,nonce:Data(sealed.nonce).base64EncodedString(),ciphertext:sealed.ciphertext.base64EncodedString(),authenticationTag:sealed.tag.base64EncodedString(),contentHash:SHA256.hash(data:clear).map{String(format:"%02x",$0)}.joined())}
}

enum OfflineCache {
    static var url:URL{FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0].appendingPathComponent("snapshot.cache")}
    static func save(_ record:SnapshotRecord)throws{let cacheKey:SymmetricKey;if let saved=try SecureStore.load("cache-key"){cacheKey=SymmetricKey(data:saved)}else{let data=Data((0..<32).map{_ in UInt8.random(in:0...255)});try SecureStore.save(data,account:"cache-key");cacheKey=SymmetricKey(data:data)};let clear=try JSONCoding.encoder.encode(record),sealed=try AES.GCM.seal(clear,using:cacheKey).combined!;try FileManager.default.createDirectory(at:url.deletingLastPathComponent(),withIntermediateDirectories:true);try sealed.write(to:url,options:[.atomic,.completeFileProtection])}
    static func load()throws->SnapshotRecord?{guard FileManager.default.fileExists(atPath:url.path),let keyData=try SecureStore.load("cache-key")else{return nil};let combined=try Data(contentsOf:url),box=try AES.GCM.SealedBox(combined:combined),clear=try AES.GCM.open(box,using:SymmetricKey(data:keyData));return try JSONCoding.decoder.decode(SnapshotRecord.self,from:clear)}
    static func clear(){try? FileManager.default.removeItem(at:url)}
}
