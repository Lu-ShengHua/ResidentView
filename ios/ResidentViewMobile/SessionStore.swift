import Foundation
import LocalAuthentication
import SwiftUI

@MainActor
final class SessionStore: ObservableObject {
    @Published var unlocked=false
    @Published var paired=false
    @Published var loading=false
    @Published var snapshot:PatientSnapshot?
    @Published var relayStatus:RelayStatus?
    @Published var offline=false
    @Published var message=""
    private var client:APIClient?

    func unlockAndLoad()async{guard !unlocked else{return};let context=LAContext();var error:NSError?;guard context.canEvaluatePolicy(.deviceOwnerAuthentication,error:&error)else{message="设备必须启用 Face ID 或锁屏密码";return};do{let success=try await context.evaluatePolicy(.deviceOwnerAuthentication,localizedReason:"查看住院患者资料");guard success else{return};unlocked=true;client=try APIClient.restore();paired=client != nil;if paired{await load()}}catch{message=error.localizedDescription}}
    func pair(code:String)async{loading=true;defer{loading=false};do{let payload=try JSONCoding.decoder.decode(PairingPayload.self,from:Data(code.utf8));guard payload.expiresAt>Date()else{throw APIError.server("配对码已过期")};let(result,_)=try await APIClient.pairAsync(payload);client=result;paired=true;await load()}catch{message=error.localizedDescription}}
    func load()async{guard let client else{return};loading=true;defer{loading=false};do{async let status=client.relayStatus();async let current=client.snapshot();relayStatus=try await status;snapshot=try await current;offline=false;message=""}catch{offline=true;snapshot=try? client.cachedSnapshot();message=snapshot==nil ? error.localizedDescription:"网络不可用，正在显示最近缓存"}}
    func refresh(patientId:String?)async{guard let client else{return};loading=true;do{let commandId=try await client.refresh(patientId:patientId);message="刷新任务已排队";for _ in 0..<120{try await Task.sleep(for:.seconds(2));let state=try await client.command(commandId);message="刷新状态：\(state.status)";if ["succeeded","partial","failed","expired"].contains(state.status){if state.status=="succeeded"||state.status=="partial"{await load()}else{loading=false};return}}message="刷新等待超时"}catch{message=error.localizedDescription};loading=false}
    func logout(){SecureStore.deleteAll();OfflineCache.clear();client=nil;snapshot=nil;paired=false;message="已退出并删除本机数据"}
}
