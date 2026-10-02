const {app,BrowserWindow,ipcMain}=require("electron");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict");
const {isEmrPatientPage}=require("../../shared/emr-session");
app.setPath("userData",fs.mkdtempSync(path.join(os.tmpdir(),"residentview-emr-test-")));
app.disableHardwareAcceleration();
let win,ready=false,context={patientId:"M009999991",token:"test-token",userCode:"test-user",role:"test-role",systemCode:"test-system"};
ipcMain.on("emr:launch-context",event=>{
  const trusted=event.sender===win.webContents&&event.senderFrame===event.sender.mainFrame&&isEmrPatientPage(event.senderFrame.url);
  event.returnValue=trusted?context:{};
});
ipcMain.on("emr:context-ready",()=>{ready=true});
ipcMain.on("emr:context-failed",()=>{throw Error("Preload rejected context")});
const timer=setTimeout(()=>{console.error("EMR test timed out");app.exit(1)},20000);
app.whenReady().then(async()=>{
  win=new BrowserWindow({show:false,webPreferences:{preload:path.resolve(__dirname,"../../emr-preload.js"),sandbox:true,contextIsolation:true,nodeIntegration:false,partition:"emr-test"}});
  const source=process.env.EMR_TEST_UTILS_PATH;
  const utils=fs.readFileSync(source,"utf8");
  const getToken=utils.slice(utils.indexOf("function getToken()"),utils.indexOf("function isChineseChar"));
  win.webContents.session.protocol.interceptBufferProtocol("http",(_request,callback)=>callback({mimeType:"text/html",data:Buffer.from(`<html><body><script>
  var COMMOMOBJ={Role:'',UserCode:'',SYS:''},INDEXInitconfigdata={InitUserInfo:{Role:'',UserCode:''}},MS_URL='';
  var compliantSession=()=>sessionStorage,$={ajaxSetup:()=>{window.bearerReady=true}},commomAjaxAsyncRest=()=>{throw Error('Unexpected authorization fallback')};
  ${getToken}
  getToken();window.firstPatient=sessionStorage.getItem('PATHosPatientID');
  </script></body></html>`)}));
  for(const id of ["M009999991","999992"]){
    context={...context,patientId:id};ready=false;
    await win.loadURL("http://132.147.100.33/EMR/emrviewdoctor/html/index.html");
    assert.equal(ready,true);
    const result=await win.webContents.executeJavaScript("({patient:firstPatient,bearer:bearerReady,oldPatient:sessionStorage.getItem('hdcPatientId'),oldVisit:sessionStorage.getItem('PatVisitNumber')})");
    assert.deepEqual(result,{patient:id,bearer:true,oldPatient:null,oldVisit:null});
    await win.webContents.executeJavaScript("sessionStorage.setItem('hdcPatientId','old');sessionStorage.setItem('PatVisitNumber','old')");
  }
  console.log("EMR sandbox preload, original getToken, and patient switching: PASS");
  clearTimeout(timer);app.exit(0);
}).catch(error=>{console.error(error.message);clearTimeout(timer);app.exit(1)});
