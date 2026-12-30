'use strict';
const Homey=require('homey');
const {requestStatus,validateSettings,isPrivateIPv4}=require('../../lib/api');
const {decode,crossed}=require('../../lib/telemetry');
const {iconFor}=require('../../lib/icons');
module.exports=class ControllerDriver extends Homey.Driver {
  async onInit(){
    for(const dir of ['above','below']){
      this.homey.flow.getDeviceTriggerCard('surplus_'+dir).registerRunListener((args,state)=>
        crossed(state?.previous,state?.current,Number(args.watts),dir));
    }
    this.homey.flow.getConditionCard('surplus_available').registerRunListener(({device,watts})=>
      device.freshSurplus()>=Number(watts));
  }
  discoveries(){
    try{
      const results=this.homey.discovery.getStrategy('goe-controller').getDiscoveryResults();
      return Object.values(results).filter(r=>r?.txt?.devicetype==='controller'&&isPrivateIPv4(r.address));
    }catch{return [];}
  }
  hostFor(serial){
    return this.discoveries().find(r=>String(r.txt.serial)===String(serial))?.address;
  }
  async onPair(session){
    let busy=false;
    session.setHandler('discover_controllers',()=>this.discoveries().map(r=>({
      name:'go-e Controller',host:r.address
    })));
    session.setHandler('verify_controller',async input=>{
      if(busy)throw Error('Connection test already running');
      busy=true;
      try{
        const settings=validateSettings(input);
        const snapshot=decode(await requestStatus(settings.host));
        if(this.getDevices().some(d=>String(d.getData().id)===snapshot.serial))
          throw Error('This controller is already paired');
        return {info:{firmware:snapshot.firmware,grid:snapshot.values.measure_power,home:snapshot.values['measure_goe_power.home'],solar:snapshot.values['measure_goe_power.solar']},
          device:{name:'go-e Controller',data:{id:snapshot.serial},
            capabilities:[...Object.keys(snapshot.values).filter(id=>snapshot.values[id]!==null),'goe_sample'],
            capabilitiesOptions:Object.fromEntries(Object.entries(snapshot.titles).filter(([id])=>snapshot.values[id]!==null).map(([id,title])=>[id,{icon:iconFor(id),title:{en:title}}])),
            settings:{...settings,firmware:snapshot.firmware}}};
      }finally{busy=false;}
    });
  }
};
