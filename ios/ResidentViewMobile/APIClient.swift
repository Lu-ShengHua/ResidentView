import Foundation
import CryptoKit
import UIKit

enum APIError: LocalizedError { case invalidResponse, server(String), notPaired
    var errorDescription:String?{switch self{case .invalidResponse:"跳板机返回无效响应";case .server(let value):value;case .notPaired:"手机尚未配对"}}
}

final class APIClient {
    private(set) var credentials: StoredSession
    private let signingKey: P256.Signing.PrivateKey
    private let groupKey: SymmetricKey

    init(credentials:StoredSession,signingKey:P256.Signing.PrivateKey,groupKey:SymmetricKey){self.credentials=credentials;self.signingKey=signingKey;self.groupKey=groupKey}

    static func pairAsync(_ payload:PairingPayload)async throws -> (APIClient,PairResponse) {
        let key=P256.Signing.PrivateKey(),deviceId=UIDevice.current.identifierForVendor?.uuidString ?? UUID().uuidString
        let input=PairInput(token:payload.token,deviceId:deviceId,name:UIDevice.current.name,publicKey:key.publicKey.x963Representation.base64EncodedString())
        var request=URLRequest(url:URL(string:"/v1/mobile/pair",relativeTo:URL(string:payload.relayUrl)!)!);request.httpMethod="POST";request.setValue("application/json",forHTTPHeaderField:"Content-Type");request.httpBody=try JSONCoding.encoder.encode(input)
        let(data,response)=try await URLSession.shared.data(for:request);try validate(response,data:data);let paired=try JSONCoding.decoder.decode(PairResponse.self,from:data)
        let session=StoredSession(relayURL:URL(string:payload.relayUrl)!,deviceId:deviceId,accessToken:paired.accessToken,refreshToken:paired.refreshToken,tokenExpiresAt:paired.expiresAt,keyVersion:payload.keyVersion)
        try SecureStore.save(try JSONCoding.encoder.encode(session),account:"session");try SecureStore.save(key.rawRepresentation,account:"signing-key");try SecureStore.save(Data(base64Encoded:payload.groupKey)!,account:"group-key")
        return(APIClient(credentials:session,signingKey:key,groupKey:try PayloadCrypto.key(from:payload.groupKey)),paired)
    }

    static func restore()throws->APIClient?{guard let sessionData=try SecureStore.load("session"),let signing=try SecureStore.load("signing-key"),let group=try SecureStore.load("group-key")else{return nil};return APIClient(credentials:try JSONCoding.decoder.decode(StoredSession.self,from:sessionData),signingKey:try P256.Signing.PrivateKey(rawRepresentation:signing),groupKey:SymmetricKey(data:group))}

    private static func validate(_ response:URLResponse,data:Data)throws{guard let http=response as? HTTPURLResponse else{throw APIError.invalidResponse};guard (200..<300).contains(http.statusCode)else{let object=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any],error=object?["error"] as? String;throw APIError.server(error ?? "请求失败（\(http.statusCode)）")}}
    private func refreshTokenIfNeeded()async throws{guard credentials.tokenExpiresAt<Date().addingTimeInterval(60)else{return};let input=TokenInput(deviceId:credentials.deviceId,refreshToken:credentials.refreshToken);var request=URLRequest(url:credentials.relayURL.appending(path:"v1/mobile/token"));request.httpMethod="POST";request.setValue("application/json",forHTTPHeaderField:"Content-Type");request.httpBody=try JSONCoding.encoder.encode(input);let(data,response)=try await URLSession.shared.data(for:request);try Self.validate(response,data:data);let result=try JSONCoding.decoder.decode(TokenResponse.self,from:data);credentials.accessToken=result.accessToken;credentials.tokenExpiresAt=result.expiresAt;try SecureStore.save(try JSONCoding.encoder.encode(credentials),account:"session")}
    private func request(path:String,method:String="GET",body:Data=Data())async throws->Data{try await refreshTokenIfNeeded();let url=credentials.relayURL.appending(path:path),timestamp=ISO8601DateFormatter().string(from:Date()),nonce=UUID().uuidString.replacingOccurrences(of:"-",with:"");let bodyHash=SHA256.hash(data:body).map{String(format:"%02x",$0)}.joined(),message="\(method)\n\(url.path)\n\(timestamp)\n\(nonce)\n\(bodyHash)",signature=try signingKey.signature(for:Data(message.utf8)).rawRepresentation.base64EncodedString();var request=URLRequest(url:url);request.httpMethod=method;request.httpBody=body.isEmpty ? nil:body;request.setValue("Bearer \(credentials.accessToken)",forHTTPHeaderField:"Authorization");request.setValue(credentials.deviceId,forHTTPHeaderField:"X-Device-ID");request.setValue(timestamp,forHTTPHeaderField:"X-Timestamp");request.setValue(nonce,forHTTPHeaderField:"X-Nonce");request.setValue(signature,forHTTPHeaderField:"X-Signature");if !body.isEmpty{request.setValue("application/json",forHTTPHeaderField:"Content-Type")};let(data,response)=try await URLSession.shared.data(for:request);try Self.validate(response,data:data);return data}

    func relayStatus()async throws->RelayStatus{let data=try await request(path:"v1/mobile/status");return try JSONCoding.decoder.decode(RelayStatus.self,from:data)}
    func snapshot()async throws->PatientSnapshot{let data=try await request(path:"v1/mobile/snapshot"),record=try JSONCoding.decoder.decode(SnapshotRecord.self,from:data);try OfflineCache.save(record);return try PayloadCrypto.decrypt(record.envelope,key:groupKey,as:PatientSnapshot.self)}
    func cachedSnapshot()throws->PatientSnapshot?{guard let record=try OfflineCache.load()else{return nil};return try PayloadCrypto.decrypt(record.envelope,key:groupKey,as:PatientSnapshot.self)}
    func refresh(patientId:String?)async throws->String{let commandId=UUID().uuidString,command=RefreshCommand(commandId:commandId,deviceId:credentials.deviceId,scope:patientId==nil ? "all":"patient",patientId:patientId ?? "",requestedAt:Date(),idempotencyKey:UUID().uuidString),envelope=try PayloadCrypto.encrypt(command,key:groupKey,keyVersion:credentials.keyVersion),input=CommandInput(commandId:commandId,idempotencyKey:command.idempotencyKey,envelope:envelope),body=try JSONCoding.encoder.encode(input);_ = try await request(path:"v1/mobile/commands",method:"POST",body:body);return commandId}
    func command(_ id:String)async throws->CommandStatus{let data=try await request(path:"v1/mobile/commands/\(id)");return try JSONCoding.decoder.decode(CommandStatus.self,from:data)}
}

private struct PairInput:Codable{let token:String;let deviceId:String;let name:String;let publicKey:String}
private struct TokenInput:Codable{let deviceId:String;let refreshToken:String}
private struct TokenResponse:Codable{let accessToken:String;let expiresAt:Date}
private struct CommandInput:Codable{let commandId:String;let idempotencyKey:String;let envelope:EncryptedEnvelope}
