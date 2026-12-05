'use strict';

const axios = require('axios');

const NOMINATIM_URL = process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org/search';
const OSRM_URL = process.env.OSRM_URL || 'https://router.project-osrm.org';
const REQUEST_TIMEOUT_MS = Number(process.env.TECHNICIAN_ROUTING_TIMEOUT_MS || 12000);
const USER_AGENT = process.env.OSM_USER_AGENT || 'CignalCarePlus-TechnicianScheduling/1.0';
const geocodeCache = new Map();
const routeCache = new Map();
const publicDemoEnabled = () => process.env.NODE_ENV === 'development' && process.env.TECHNICIAN_PUBLIC_DEMO_ROUTING === 'true';
function publicHost(value, hosts) {
  try { return hosts.includes(new URL(value).hostname.toLowerCase()); }
  catch (_) { return false; }
}
const publicRouter = publicHost(OSRM_URL, ['router.project-osrm.org','routing.openstreetmap.de','test.project-osrm.org']);
const publicGeocoder = publicHost(NOMINATIM_URL, ['nominatim.openstreetmap.org']);
// One queue for this process: at most one outbound public request per second.
let publicQueue = Promise.resolve();
let lastPublicRequest = 0;
let publicCooldownUntil = 0;
function providerGet(url, config, isPublic) {
  if (!isPublic) return axios.get(url, config);
  const task = publicQueue.then(async () => {
    if (Date.now() < publicCooldownUntil) throw Object.assign(new Error('Public provider temporarily unavailable'), {code:'PUBLIC_COOLDOWN'});
    const delay = Math.max(0, 1100 - (Date.now() - lastPublicRequest));
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    lastPublicRequest = Date.now();
    try { return await axios.get(url, config); }
    catch (error) {
      const status=error?.response?.status;
      if (status === 429 || status === 403 || status >= 500 || !status) publicCooldownUntil=Date.now()+30000;
      throw error;
    }
  });
  publicQueue = task.catch(() => {});
  return task;
}
function safeProviderError(error) {
  const status = error?.response?.status;
  const code = String(error?.code || '');
  if (code === 'PUBLIC_COOLDOWN') return 'Public routing temporarily unavailable; try again later';
  if (status === 429) return 'Routing provider rate limit reached';
  if (status === 403) return 'Routing provider denied access';
  if (Number.isInteger(status)) return `Routing provider HTTP ${status}`;
  if (['ECONNABORTED','ETIMEDOUT','ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET'].includes(code)) return `Routing connection: ${code}`;
  return 'Routing or geocoding request failed';
}
function cachePut(cache,key,value) {
  if (cache.size >= 500) cache.delete(cache.keys().next().value);
  cache.set(key,value);
}

function coordinateKey(point) {
  return Number(point.latitude).toFixed(5) + ',' + Number(point.longitude).toFixed(5);
}

function validPoint(point) {
  if (!point || point.latitude == null || point.longitude == null || String(point.latitude).trim() === '' || String(point.longitude).trim() === '') return false;
  const latitude = Number(point.latitude);
  const longitude = Number(point.longitude);
  return Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
    Number.isFinite(longitude) && Math.abs(longitude) <= 180;
}

async function geocodeAddress(address) {
  const query = String(address || '').trim();
  if (!query) throw new Error('A service address is required for route estimation.');
  if (publicGeocoder) throw new Error('Public address geocoding is disabled. Use a map pin or an approved private geocoder.');
  const key = query.toLowerCase();
  if (geocodeCache.has(key)) return geocodeCache.get(key);

  const response = await providerGet(NOMINATIM_URL, {
    params: {
      format: 'jsonv2',
      q: query + ', Batangas, Philippines',
      limit: 1,
      countrycodes: 'ph',
    },
    headers: { 'User-Agent': USER_AGENT },
    timeout: REQUEST_TIMEOUT_MS,
  }, publicGeocoder).catch(error => { throw new Error(safeProviderError(error)); });

  const result = Array.isArray(response.data) ? response.data[0] : null;
  if (!result) throw new Error('The service address could not be located. Please verify the address or select a map pin.');

  const point = {
    latitude: Number(result.lat),
    longitude: Number(result.lon),
  };
  if (!validPoint(point)) throw new Error('The map provider returned an invalid service location.');

  cachePut(geocodeCache,key,point);
  return point;
}

async function resolvePoint(input) {
  if (validPoint(input)) {
    return {
      latitude: Number(input.latitude),
      longitude: Number(input.longitude),
    };
  }
  return geocodeAddress(input?.address);
}

async function estimateRoute(originInput, destinationInput) {
  if (publicRouter && !publicDemoEnabled()) throw new Error('Public demo routing is disabled. Use an approved private OSRM service or review travel manually.');
  const origin = await resolvePoint(originInput);
  const destination = await resolvePoint(destinationInput);
  const cacheKey = coordinateKey(origin) + '|' + coordinateKey(destination);
  if (routeCache.has(cacheKey)) return routeCache.get(cacheKey);

  const coordinates = [
    origin.longitude + ',' + origin.latitude,
    destination.longitude + ',' + destination.latitude,
  ].join(';');
  const response = await providerGet(
    OSRM_URL.replace(/\/$/, '') + '/route/v1/driving/' + coordinates,
    {
      params: {
        overview: 'false',
        alternatives: 'false',
        steps: 'false',
      },
      headers: { 'User-Agent': USER_AGENT },
      timeout: REQUEST_TIMEOUT_MS,
    }, publicRouter
  ).catch(error => { throw new Error(safeProviderError(error)); });

  const route = response.data?.routes?.[0];
  const durationSeconds = typeof route?.duration === 'number' ? route.duration : NaN;
  const distanceMeters = typeof route?.distance === 'number' ? route.distance : NaN;
  if (!Number.isFinite(durationSeconds) || !Number.isFinite(distanceMeters) || durationSeconds < 0 || distanceMeters < 0) {
    throw new Error('The routing provider did not return a usable route.');
  }

  const result = {
    durationMinutes: Math.max(1, Math.ceil(durationSeconds / 60)),
    distanceKm: Number((distanceMeters / 1000).toFixed(2)),
    provider: 'osrm',
    origin,
    destination,
    trafficAware: false,
  };
  cachePut(routeCache,cacheKey,result);
  return result;
}

function clearRoutingCache() {
  geocodeCache.clear();
  routeCache.clear();
}

module.exports = {
  geocodeAddress,
  resolvePoint,
  estimateRoute,
  clearRoutingCache,
};
