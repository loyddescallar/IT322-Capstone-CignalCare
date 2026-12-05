// Explicit, local opt-in. Uses only public landmark coordinates, never subscriber data.
'use strict';
require('dotenv').config();
const {estimateRoute}=require('../services/technicianRoutingService');
async function main(){
  if(process.env.NODE_ENV!=='development'||!process.argv.includes('--demo-public-landmarks')){
    console.log('No network request made. Run only in development with --demo-public-landmarks.');return;
  }
  console.log('Public demo routing enabled:',process.env.TECHNICIAN_PUBLIC_DEMO_ROUTING==='true');
  // Illustrative public-area coordinates, not actual subscriber or dispatch locations.
  const a={latitude:13.9377,longitude:120.7324};
  const b={latitude:13.9630,longitude:120.8060};
  try{
    const route=await estimateRoute(a,b);
    console.log('ROUTING CONNECTION: OK',JSON.stringify({distanceKm:route.distanceKm,durationMinutes:route.durationMinutes,trafficAware:route.trafficAware}));
  }catch(error){console.error('ROUTING CONNECTION: NOT READY —',error.message);process.exitCode=1;}
}
main().catch(()=>{process.exitCode=1;});
