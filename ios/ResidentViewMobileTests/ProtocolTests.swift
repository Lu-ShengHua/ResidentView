import XCTest
import CryptoKit
@testable import ResidentViewMobile

final class ProtocolTests:XCTestCase {
    func testEnvelopeRoundTrip()throws{let key=SymmetricKey(size:.bits256),command=RefreshCommand(commandId:"1",deviceId:"phone",scope:"all",patientId:"",requestedAt:Date(timeIntervalSince1970:1_700_000_000),idempotencyKey:"same"),envelope=try PayloadCrypto.encrypt(command,key:key,keyVersion:2),decoded:RefreshCommand=try PayloadCrypto.decrypt(envelope,key:key,as:RefreshCommand.self);XCTAssertEqual(decoded.commandId,"1");XCTAssertEqual(envelope.keyVersion,2)}
    func testPairingDateDecode()throws{let json=#"{"protocolVersion":1,"relayUrl":"https://relay.example.ts.net","token":"x","groupKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=","keyVersion":1,"expiresAt":"2026-08-16T12:00:00.123Z"}"#.data(using:.utf8)!;XCTAssertNoThrow(try JSONCoding.decoder.decode(PairingPayload.self,from:json))}
}
