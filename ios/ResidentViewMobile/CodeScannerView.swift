import SwiftUI
import AVFoundation

struct CodeScannerView:UIViewControllerRepresentable {
    let completion:(String)->Void
    func makeUIViewController(context:Context)->ScannerController{let controller=ScannerController();controller.completion=completion;return controller}
    func updateUIViewController(_ uiViewController:ScannerController,context:Context){}
}

final class ScannerController:UIViewController,AVCaptureMetadataOutputObjectsDelegate {
    var completion:((String)->Void)?
    private let session=AVCaptureSession()
    override func viewDidLoad(){super.viewDidLoad();view.backgroundColor=.black;guard let device=AVCaptureDevice.default(for:.video),let input=try? AVCaptureDeviceInput(device:device),session.canAddInput(input)else{return};session.addInput(input);let output=AVCaptureMetadataOutput();guard session.canAddOutput(output)else{return};session.addOutput(output);output.setMetadataObjectsDelegate(self,queue:.main);output.metadataObjectTypes=[.qr];let layer=AVCaptureVideoPreviewLayer(session:session);layer.videoGravity=.resizeAspectFill;layer.frame=view.bounds;view.layer.addSublayer(layer)}
    override func viewDidAppear(_ animated:Bool){super.viewDidAppear(animated);if !session.isRunning{session.startRunning()}}
    override func viewDidLayoutSubviews(){super.viewDidLayoutSubviews();(view.layer.sublayers?.first as? AVCaptureVideoPreviewLayer)?.frame=view.bounds}
    func metadataOutput(_ output:AVCaptureMetadataOutput,didOutput metadataObjects:[AVMetadataObject],from connection:AVCaptureConnection){guard let value=(metadataObjects.first as? AVMetadataMachineReadableCodeObject)?.stringValue else{return};session.stopRunning();completion?(value)}
    deinit{session.stopRunning()}
}
