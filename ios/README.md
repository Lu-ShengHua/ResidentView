# ResidentView Mobile

原生 SwiftUI iPhone 客户端，最低部署目标 iOS 17。使用 Swift Charts、CryptoKit、Keychain、LocalAuthentication 和 AVFoundation，不依赖第三方 SDK。

在 Mac 上打开 `ResidentViewMobile.xcodeproj`，设置开发团队后构建。Windows 环境不能执行 Xcode 编译或签名，因此合入前必须在 Mac 上运行 `ResidentViewMobileTests`，并分别用模拟器和真机验证二维码、Face ID、Tailscale HTTPS、离线缓存和后台隐私遮罩。

应用只支持查看和刷新。任何患者增删、接口设置、打印或日志功能均故意不提供。
