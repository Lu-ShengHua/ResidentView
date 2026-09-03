import SwiftUI

@main
struct ResidentViewMobileApp: App {
    @StateObject private var session = SessionStore()
    @Environment(\.scenePhase) private var scenePhase
    @State private var privacyShield = false

    var body: some Scene {
        WindowGroup {
            ZStack {
                RootView().environmentObject(session)
                if privacyShield { Color(.systemBackground).ignoresSafeArea().overlay(Image(systemName: "cross.case.fill").font(.system(size: 52)).foregroundStyle(.blue)) }
            }
            .task { await session.unlockAndLoad() }
            .onChange(of: scenePhase) { _, phase in privacyShield = phase != .active }
        }
    }
}
