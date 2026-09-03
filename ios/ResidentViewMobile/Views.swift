import SwiftUI
import Charts

struct RootView: View {
    @EnvironmentObject var session:SessionStore
    var body: some View {
        Group {
            if !session.unlocked { ContentUnavailableView("ResidentView 已锁定",systemImage:"lock.fill",description:Text(session.message.isEmpty ? "请通过 Face ID 或设备密码解锁":"\(session.message)")) }
            else if !session.paired { PairingView() }
            else { PatientListView() }
        }
        .overlay(alignment:.bottom){if !session.message.isEmpty{Text(session.message).font(.footnote).padding(10).background(.thinMaterial,in:Capsule()).padding()}}
    }
}

struct PairingView:View {
    @EnvironmentObject var session:SessionStore
    @State private var code=""
    @State private var scanning=false
    var body:some View{NavigationStack{Form{Section("由内网 ResidentView 发起配对"){Button("扫描配对二维码"){scanning=true};TextEditor(text:$code).frame(minHeight:100).font(.caption);Button("使用配对码"){Task{await session.pair(code:code)}}.disabled(code.isEmpty||session.loading)}Section{Text("二维码包含病例解密密钥，有效期五分钟。只应当面扫描，不要拍照或转发。").font(.footnote).foregroundStyle(.secondary)}}.navigationTitle("连接 ResidentView").sheet(isPresented:$scanning){CodeScannerView{value in code=value;scanning=false;Task{await session.pair(code:value)}}.ignoresSafeArea()}}}
}

struct FreshnessBanner:View {
    let generatedAt:Date;let offline:Bool
    var age:TimeInterval{Date().timeIntervalSince(generatedAt)}
    var color:Color{offline||age>7200 ? .red:age>1800 ? .orange:.green}
    var body:some View{HStack{Circle().fill(color).frame(width:8,height:8);Text(offline ? "离线缓存 · \(generatedAt.formatted(date:.abbreviated,time:.shortened))":"数据生成于 \(generatedAt.formatted(date:.abbreviated,time:.shortened))");Spacer()}.font(.caption).padding(9).background(color.opacity(0.12))}
}

struct PatientListView:View {
    @EnvironmentObject var session:SessionStore
    var body:some View{NavigationStack{VStack(spacing:0){if let snapshot=session.snapshot{FreshnessBanner(generatedAt:snapshot.generatedAt,offline:session.offline);List(snapshot.patients){patient in NavigationLink{PatientDetailView(patientId:patient.id)}label:{VStack(alignment:.leading,spacing:5){HStack{Text(patient.name).font(.headline);if patient.discharged==true{Text("已出院").font(.caption).foregroundStyle(.secondary)}};Text(patient.location).font(.subheadline).foregroundStyle(.secondary);Text(patient.primaryDiagnosis ?? patient.diagnosis ?? "暂无诊断").font(.caption).lineLimit(1)}}}.refreshable{await session.load()}}else{ContentUnavailableView("暂无快照",systemImage:"cross.case",description:Text("请检查跳板机连接后刷新"))}}.navigationTitle("住院患者").toolbar{ToolbarItemGroup(placement:.topBarTrailing){if session.loading{ProgressView()}else{Button{Task{await session.refresh(patientId:nil)}}label:{Image(systemName:"arrow.clockwise")}};Menu{Button("刷新全部患者"){Task{await session.refresh(patientId:nil)}};Button("退出并删除本机数据",role:.destructive){session.logout()}}label:{Image(systemName:"ellipsis.circle")}}}}}
}

struct PatientDetailView:View {
    @EnvironmentObject var session:SessionStore
    let patientId:String
    @State private var tab="overview"
    var patient:Patient?{session.snapshot?.patients.first{$0.id==patientId}}
    var body:some View{Group{if let patient{ScrollView{VStack(alignment:.leading,spacing:14){VStack(alignment:.leading){Text(patient.location).foregroundStyle(.secondary);Text(patient.primaryDiagnosis ?? patient.diagnosis ?? "暂无诊断");if let error=patient.lastRefreshError,!error.isEmpty{Label("上次刷新失败，已保留旧资料",systemImage:"exclamationmark.triangle").foregroundStyle(.orange).font(.caption)}}.frame(maxWidth:.infinity,alignment:.leading);Picker("内容",selection:$tab){Text("概览").tag("overview");Text("护理").tag("nursing");Text("EMR").tag("emr")}.pickerStyle(.segmented);switch tab{case "nursing":RecordSection(title:"护理记录",records:patient.nursing);case "emr":EMRView(patient:patient);default:OverviewView(patient:patient)}}.padding()}}else{ContentUnavailableView("患者已不在清单中",systemImage:"person.crop.circle.badge.xmark")}}.navigationTitle(patient?.name ?? "患者").toolbar{Button("刷新"){Task{await session.refresh(patientId:patientId)}}}}
}

struct OverviewView:View {
    let patient:Patient
    @State private var metric="temperature"
    let labels=["temperature":"体温","heartRate":"心率","systolic":"收缩压","diastolic":"舒张压","bloodGlucose":"血糖","drainage":"引流量"]
    var points:[Vital]{patient.vitals.filter{$0.metric==metric}.sorted{$0.date<$1.date}}
    var body:some View{VStack(alignment:.leading,spacing:12){ScrollView(.horizontal,showsIndicators:false){HStack{ForEach(labels.keys.sorted(),id:\.self){key in Button(labels[key]!){metric=key}.buttonStyle(.borderedProminent).tint(metric==key ? .blue:.gray)}}};GroupBox(labels[metric] ?? metric){Chart(points){point in LineMark(x:.value("时间",point.date),y:.value("数值",point.value)).interpolationMethod(.catmullRom);PointMark(x:.value("时间",point.date),y:.value("数值",point.value))}.frame(height:250).chartXAxis{AxisMarks(values:.stride(by:.day)){_ in AxisGridLine();AxisValueLabel(format:.dateTime.month().day())}}}.frame(maxWidth:.infinity);if points.isEmpty{Text("暂无该指标数据").foregroundStyle(.secondary)}}}
}

struct EMRView:View {
    let patient:Patient
    var body:some View{VStack(alignment:.leading,spacing:14){RecordSection(title:"长期医嘱",records:patient.orders.long);RecordSection(title:"临时医嘱",records:patient.orders.short);RecordSection(title:"入院记录与病程",records:patient.notes);RecordSection(title:"检查 / 影像",records:patient.imaging);RecordSection(title:"检验",records:patient.labs)}}
}

struct RecordSection:View {
    let title:String;let records:[ClinicalRecord]
    var body:some View{GroupBox(title){if records.isEmpty{Text("暂无资料").foregroundStyle(.secondary).frame(maxWidth:.infinity,alignment:.leading)}else{LazyVStack(alignment:.leading,spacing:0){ForEach(records){record in VStack(alignment:.leading,spacing:5){Text(record.displayTitle).font(.headline);if !record.displayDate.isEmpty{Text(record.displayDate).font(.caption).foregroundStyle(.secondary)};if !record.displayText.isEmpty{Text(record.displayText).textSelection(.enabled)}}.frame(maxWidth:.infinity,alignment:.leading).padding(.vertical,9);Divider()}}}}}
}
