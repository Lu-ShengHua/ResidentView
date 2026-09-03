import Foundation

struct PairingPayload: Codable {
    let protocolVersion: Int
    let relayUrl: String
    let token: String
    let groupKey: String
    let keyVersion: Int
    let expiresAt: Date
}

struct EncryptedEnvelope: Codable {
    let protocolVersion: Int
    let cryptoVersion: Int
    let keyVersion: Int
    let nonce: String
    let ciphertext: String
    let authenticationTag: String
    let contentHash: String
}

struct SnapshotRecord: Codable { let revision: String; let generatedAt: Date; let byteLength: Int; let envelope: EncryptedEnvelope }
struct SourceStatus: Decodable { var online: Bool; var reason: String?; var lastErrorCode: String? }
struct PatientSnapshot: Decodable { let schemaVersion: Int; let revision: String; let generatedAt: Date; let sourceStatus: SourceStatus; let patients: [Patient] }

struct Vital: Decodable, Identifiable {
    var id: String { "\(metric)-\(date.timeIntervalSince1970)-\(value)" }
    let date: Date
    let metric: String
    let value: Double
    var unit: String?
    var label: String?
}

struct ClinicalRecord: Decodable, Identifiable {
    var id: String { [title, orderName, examItemName, name, date?.description, text].compactMap{$0}.joined(separator:"|") }
    var title: String?
    var orderName: String?
    var examItemName: String?
    var itemName: String?
    var name: String?
    var date: String?
    var orderDate: String?
    var examRptDate: String?
    var reportDate: String?
    var inspectionDate: String?
    var text: String?
    var diagnoseComments: String?
    var inspectionValue: String?
    var result: String?
    var status: String?
    var pendingResultStatus: String?
    var unit: String?
    var units: String?

    var displayTitle: String { title ?? orderName ?? examItemName ?? itemName ?? name ?? "未命名记录" }
    var displayDate: String { date ?? orderDate ?? examRptDate ?? reportDate ?? inspectionDate ?? "" }
    var displayText: String { text ?? diagnoseComments ?? inspectionValue ?? result ?? pendingResultStatus ?? status ?? "" }
    enum CodingKeys:String,CodingKey{case title,orderName,examItemName,itemName,name,date,orderDate,examRptDate,reportDate,inspectionDate,text,diagnoseComments,inspectionValue,result,status,pendingResultStatus,unit,units}
    init(from decoder:Decoder)throws{let box=try decoder.container(keyedBy:CodingKeys.self);func value(_ key:CodingKeys)->String?{if let text=try? box.decodeIfPresent(String.self,forKey:key){return text};if let number=try? box.decodeIfPresent(Double.self,forKey:key){return String(number)};return nil};title=value(.title);orderName=value(.orderName);examItemName=value(.examItemName);itemName=value(.itemName);name=value(.name);date=value(.date);orderDate=value(.orderDate);examRptDate=value(.examRptDate);reportDate=value(.reportDate);inspectionDate=value(.inspectionDate);text=value(.text);diagnoseComments=value(.diagnoseComments);inspectionValue=value(.inspectionValue);result=value(.result);status=value(.status);pendingResultStatus=value(.pendingResultStatus);unit=value(.unit);units=value(.units)}
}

struct OrderGroups: Decodable {
    var long:[ClinicalRecord]=[];var short:[ClinicalRecord]=[]
    enum CodingKeys:String,CodingKey{case long,short}
    init(){}
    init(from decoder:Decoder)throws{if let array=try? decoder.singleValueContainer().decode([ClinicalRecord].self){short=array;return};let box=try decoder.container(keyedBy:CodingKeys.self);long=try box.decodeIfPresent([ClinicalRecord].self,forKey:.long) ?? [];short=try box.decodeIfPresent([ClinicalRecord].self,forKey:.short) ?? []}
}

struct Patient: Decodable, Identifiable {
    let id: String
    var name: String
    var bed: String?
    var ward: String?
    var cmisWard: String?
    var cmisBed: String?
    var cmisInpNo: String?
    var admission: String?
    var diagnosis: String?
    var primaryDiagnosis: String?
    var discharged: Bool?
    var updatedAt: Date?
    var lastRefreshError: String?
    var vitals: [Vital] = []
    var nursing: [ClinicalRecord] = []
    var orders: OrderGroups = .init()
    var imaging: [ClinicalRecord] = []
    var labs: [ClinicalRecord] = []
    var notes: [ClinicalRecord] = []

    var location: String { [cmisWard,cmisBed.map{"\($0)床"},ward,bed].compactMap{$0}.filter{!$0.isEmpty}.joined(separator:" · ") }

    enum CodingKeys:String,CodingKey{case id,name,bed,ward,cmisWard,cmisBed,cmisInpNo,admission,diagnosis,primaryDiagnosis,discharged,updatedAt,lastRefreshError,vitals,nursing,orders,imaging,labs,notes}
    init(from decoder:Decoder)throws{let box=try decoder.container(keyedBy:CodingKeys.self);id=try box.decode(String.self,forKey:.id);name=try box.decodeIfPresent(String.self,forKey:.name) ?? "未命名";bed=try box.decodeIfPresent(String.self,forKey:.bed);ward=try box.decodeIfPresent(String.self,forKey:.ward);cmisWard=try box.decodeIfPresent(String.self,forKey:.cmisWard);cmisBed=try box.decodeIfPresent(String.self,forKey:.cmisBed);cmisInpNo=try box.decodeIfPresent(String.self,forKey:.cmisInpNo);admission=try box.decodeIfPresent(String.self,forKey:.admission);diagnosis=try box.decodeIfPresent(String.self,forKey:.diagnosis);primaryDiagnosis=try box.decodeIfPresent(String.self,forKey:.primaryDiagnosis);discharged=try box.decodeIfPresent(Bool.self,forKey:.discharged);updatedAt=try box.decodeIfPresent(Date.self,forKey:.updatedAt);lastRefreshError=try box.decodeIfPresent(String.self,forKey:.lastRefreshError);vitals=try box.decodeIfPresent([Vital].self,forKey:.vitals) ?? [];nursing=try box.decodeIfPresent([ClinicalRecord].self,forKey:.nursing) ?? [];orders=try box.decodeIfPresent(OrderGroups.self,forKey:.orders) ?? .init();imaging=try box.decodeIfPresent([ClinicalRecord].self,forKey:.imaging) ?? [];labs=try box.decodeIfPresent([ClinicalRecord].self,forKey:.labs) ?? [];notes=try box.decodeIfPresent([ClinicalRecord].self,forKey:.notes) ?? []}
}

struct RelayStatus: Codable { let agentOnline: Bool; let lastHeartbeat: Date?; let snapshotRevision: String?; let snapshotGeneratedAt: Date?; let snapshotBytes: Int; let deviceCount: Int; let queuedCommands: Int }
struct CommandStatus: Codable { let commandId: String; let status: String; let errorCode: String?; let snapshotRevision: String?; let startedAt: Date?; let finishedAt: Date? }
struct RefreshCommand: Codable { let schemaVersion = 1; let commandId: String; let deviceId: String; let scope: String; let patientId: String; let requestedAt: Date; let idempotencyKey: String }
struct PairResponse: Codable { let deviceId: String; let accessToken: String; let refreshToken: String; let expiresAt: Date }

enum JSONCoding {
    static let encoder: JSONEncoder = { let value=JSONEncoder();value.dateEncodingStrategy = .iso8601;value.outputFormatting=[.sortedKeys,.withoutEscapingSlashes];return value }()
    static let decoder: JSONDecoder = { let value=JSONDecoder();value.dateDecodingStrategy = .custom { decoder in let text=try decoder.singleValueContainer().decode(String.self);let fractional=ISO8601DateFormatter();fractional.formatOptions=[.withInternetDateTime,.withFractionalSeconds];if let date=fractional.date(from:text) ?? ISO8601DateFormatter().date(from:text){return date};throw DecodingError.dataCorruptedError(in:try decoder.singleValueContainer(),debugDescription:"Invalid ISO-8601 date") };return value }()
}
