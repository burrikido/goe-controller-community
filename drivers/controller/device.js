'use strict';
const Homey=require('homey');
const {requestStatus,validateSettings}=require('../../lib/api');
const {decode,BASE}=require('../../lib/telemetry');
const {iconFor}=require('../../lib/icons');
module.exports=class ControllerDevice extends Homey.Device {
  async onInit(){
    this.disposed=false;this.busy=false;this.epoch=0;this.failures=0;this.timer=null;
    this.previousSurplus=null;this.lastSample=0;this.lastTitles=new Map();
    this.config=validateSettings(this.getSettings());
    await this.setUnavailable('Waiting for controller readings');
    await this.poll();
  }
  schedule(ms){
    if(this.disposed)return;
    if(this.timer!==null)this.homey.clearTimeout(this.timer);
    this.timer=this.homey.setTimeout(()=>{this.timer=null;this.poll().catch(()=>this.error('Controller poll failed'));},ms);
  }
  freshSurplus(){
    if(!this.getAvailable()||!this.lastSample||Date.now()-this.lastSample>Math.max(20000,2*this.config.interval*1000+7000))
      throw Error('Controller readings unavailable or stale');
    return this.previousSurplus;
  }
  async apply(snapshot,valid){
    const values=snapshot.values;
    // Do not feed a decreasing native cumulative counter into Homey Energy.
    for(const id of BASE.slice(1)){
      const old=this.getCapabilityValue(id);
      if(typeof old==='number'&&Number.isFinite(old)&&values[id]<old-0.001)
        throw Error('Grid energy counter decreased; check controller meter reset');
    }
    for(const [id,value] of Object.entries(values)){
      if(!valid())return;
      if(!this.hasCapability(id)){
        if(value===null)continue;
        await this.addCapability(id);
        if(!valid())return;
      }
      const title=snapshot.titles[id];
      if(title&&this.lastTitles.get(id)!==title){
        const prev=this.getCapabilityOptions(id)||{};
        const chosenIcon=iconFor(id);
        if((prev.title!==title&&prev.title?.en!==title)||prev.icon!==chosenIcon){
          try {await this.setCapabilityOptions(id,{...prev,title:{en:title},...(chosenIcon?{icon:chosenIcon}:{})});}
          catch {if(!BASE.includes(id))await this.setCapabilityOptions(id,{title:{en:title}});}
        }
        this.lastTitles.set(id,title);
      }
      if(!valid())return;
      if(this.getCapabilityValue(id)!==value)await this.setCapabilityValue(id,value);
    }
    // A disconnected/unassigned category is unknown, never a fake zero.
    for(const id of this.getCapabilities()){
      if(!valid())return;
      if(!Object.hasOwn(values,id)&&id!=='goe_sample'&&this.getCapabilityValue(id)!==null)
        await this.setCapabilityValue(id,null);
    }
    if(!valid())return;
    if(this.getSetting('firmware')!==snapshot.firmware)await this.setSettings({firmware:snapshot.firmware});
    if(!valid())return;
    if(this.hasCapability('goe_sample'))await this.setCapabilityValue('goe_sample',new Date().toISOString());
  }
  async poll(){
    if(this.disposed||this.busy)return;
    this.busy=true;
    const generation=this.epoch,valid=()=>!this.disposed&&this.epoch===generation;
    try{
      const serial=String(this.getData().id);
      // A paired serial is checked on every response, even after DHCP address changes.
      const host=this.driver.hostFor(serial)||this.config.host;
      const snapshot=decode(await requestStatus(host),serial);
      if(!valid())return;
      await this.apply(snapshot,valid);
      if(!valid())return;
      if(!this.getAvailable())await this.setAvailable();
      if(!valid())return;
      const previous=this.previousSurplus,current=snapshot.values['measure_goe_power.grid_export'];
      this.lastSample=Date.now();this.previousSurplus=current;this.failures=0;
      this.diagnostics={firmware:snapshot.firmware,receivedAt:new Date(this.lastSample).toISOString(),values:snapshot.values,raw:snapshot.diagnostics};
      if(previous!==null&&current!==previous){
        const dir=current>previous?'above':'below';
        this.homey.flow.getDeviceTriggerCard('surplus_'+dir).trigger(this,{surplus:current},{previous,current})
          .catch(()=>this.error('Surplus Flow trigger failed'));
      }
    }catch(error){
      if(valid()){
        this.previousSurplus=null;this.lastSample=0;this.failures++;
        await this.setUnavailable(error.message).catch(()=>{});
      }
    }finally{
      this.busy=false;
      if(!this.disposed)this.schedule(generation===this.epoch?
        Math.min(300000,this.config.interval*1000*Math.max(1,2**Math.min(this.failures,4))):0);
    }
  }
  async onSettings({newSettings,changedKeys}){
    if(!changedKeys.some(k=>['host','interval'].includes(k)))return;
    this.config=validateSettings(newSettings);
    this.epoch++;this.previousSurplus=null;this.lastSample=0;
    await this.setUnavailable('Waiting for new controller settings');
    this.schedule(0);
  }
  async onDeleted(){this.disposed=true;this.epoch++;if(this.timer!==null)this.homey.clearTimeout(this.timer);}
  async onUninit(){await this.onDeleted();}
};
