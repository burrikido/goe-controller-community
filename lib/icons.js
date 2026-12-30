'use strict';
const bases=Object.freeze({
  measure_goe_power:'current-measurement',meter_goe_energy:'load-balancing',
  measure_goe_pf:'current-measurement',measure_goe_rssi:'wlan-hotspot',
  measure_goe_uptime:'ladetimer',measure_goe_reboots:'backend',
  measure_goe_brightness:'photovoltaik',measure_goe_modbus_reads:'api',
  measure_goe_modbus_writes:'api',measure_goe_tariff:'flex-rates',goe_sample:'ladetimer'
});
function iconFor(id){
  const [base,suffix='']=id.split('.');
  let name;
  if(['measure_voltage','measure_current','measure_goe_pf'].includes(base))name='current-measurement';
  else if(suffix.startsWith('home'))name='smart-home';
  else if(suffix.startsWith('solar'))name='photovoltaik';
  else if(suffix.startsWith('car'))name='gemini';
  else if(suffix.startsWith('battery'))name='goe-bms';
  else if(suffix.startsWith('grid')||base==='measure_power'||base==='meter_power')name='load-balancing';
  else if(suffix.startsWith('clamp'))name='current-measurement';
  else if(suffix.startsWith('relay'))name='dyn-load-balancing';
  else name=bases[base]||'current-measurement';
  return '/assets/energy-icons/'+name+'.svg';
}
module.exports={iconFor};
