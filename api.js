'use strict';
module.exports={
  async diagnostics({homey}){
    const drivers=homey.drivers.getDriver('controller');
    return drivers.getDevices().map(d=>({
      name:d.getName(),
      available:d.getAvailable(),
      snapshot:d.diagnostics??null
    }));
  }
};
