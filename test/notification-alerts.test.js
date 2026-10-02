const test=require('node:test'),assert=require('node:assert/strict');const {specialLabAlert:alert,specialNotificationAlert}=require('../public/notification-alerts');
const lab=(name,value,unit='')=>({inspItemDesc:name,inspectionValue:value,inspResultUnitCode:unit});
test('user thresholds are strict and work without upstream abnormal flags',()=>{
 for(const [name,low,edge,high] of [['钠',134.9,135,145.1],['钾',3.4,3.5,5.1]]){assert.equal(alert(lab(name,low)).category,'electrolyte');assert.equal(alert(lab(name,edge)),null);assert.equal(alert(lab(name,high)).category,'electrolyte');}
 for(const [name,value] of [['钠',145],['钾',5],['血红蛋白',90],['血小板',150]])assert.equal(alert(lab(name,value)),null);
 assert.equal(alert(lab('血红蛋白',89)).category,'blood');assert.ok(alert(lab('HGB',8.9,'g/dL')));assert.equal(alert(lab('PLT',149,'10^9/L')).category,'blood');
 assert.equal(alert(lab('血糖',20)),null);assert.equal(alert(lab('钠',140,'mg/dL')),null);assert.equal(alert(lab('尿钠',120)),null);
});
test('infection rules require explicit positivity and target the requested assays',()=>{
 for(const name of ['乙肝病毒表面抗原','丙肝核心抗原','梅毒螺旋体抗体','HIV抗原抗体']){assert.equal(alert(lab(name,'阳性')).category,'infection');assert.equal(alert(lab(name,'阴性')),null);assert.equal(alert(lab(name,'non-reactive')),null);}
 assert.equal(alert(lab('乙肝表面抗体','阳性')),null);assert.equal(alert(lab('丙肝抗体','阳性')),null);assert.equal(alert(lab('HIV抗体','1.2')),null);assert.ok(alert(lab('HIV抗体','positive')));
});
test('notification severity is shared and includes every matching reason',()=>{
 const item={type:'lab',results:[lab('钠',130),lab('血小板',100),lab('HIV抗体','阳性')]};const result=specialNotificationAlert(item);assert.equal(result.category,'infection');assert.equal(result.alerts.length,3);assert.match(result.reason,/血钠低于 135/);assert.equal(specialNotificationAlert({type:'imaging',results:item.results}),null);
});
