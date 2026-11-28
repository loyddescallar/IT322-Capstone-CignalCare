'use strict';

const axios = require('axios');

const NOMINATIM_URL = process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org/search';
const OSRM_URL = process.env.OSRM_URL || 'https://router.project-osrm.org';
const REQUEST_TIMEOUT_MS = Number(process.env.TECHNICIAN_ROUTING_TIMEOUT_MS || 12000);
const USER_AGENT = process.env.OSM_USER_AGENT || 'CignalCarePlus-TechnicianScheduling/1.0';
const geocodeCache = new Map();
const routeCache = new Map();

function coordinateKey(point) {
  return Number(point.latitude).toFixed(5) + ',' + Number(point.longitude).toFixed(5);
}

function validPoint(point) {
  if (!point) return false;
  const latitude = Number(point.latitude);
  const longitude = Number(point.longitude);
  return Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
    Number.isFinite(longitude) && Math.abs(longitude) <= 180;
}

async function geocodeAddress(address) {
  const query = String(address || '').trim();
  if (!query) throw new Error('A service address is required for route estimation.');
  const key = query.toLowerCase();
  if (geocodeCache.has(key)) return geocodeCache.get(key);

  const response = await axios.get(NOMINATIM_URL, {
    params: {
      format: 'jsonv2',
      q: query + ', Batangas, Philippines',
      limit: 1,
      countrycodes: 'ph',
    },
    headers: { 'User-Agent': USER_AGENT },
    timeout: REQUEST_TIMEOUT_MS,
  });

  const result = Array.isArray(response.data) ? response.data[0] : null;
  if (!result) throw new Error('The service address could not be located. Please verify the address or select a map pin.');

  const point = {
    latitude: Number(result.lat),
    longitude: Number(result.lon),
  };
  if (!validPoint(point)) throw new Error('The map provider returned an invalid service location.');

  geocodeCache.set(key, point);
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
  const origin = await resolvePoint(originInput);
  const destination = await resolvePoint(destinationInput);
  const cacheKey = coordinateKey(origin) + '|' + coordinateKey(destination);
  if (routeCache.has(cacheKey)) return routeCache.get(cacheKey);

  const coordinates = [
    origin.longitude + ',' + origin.latitude,
    destination.longitude + ',' + destination.latitude,
  ].join(';');
  const response = await axios.get(
    OSRM_URL.replace(/\/$/, '') + '/route/v1/driving/' + coordinates,
    {
      params: {
        overview: 'false',
        alternatives: 'false',
        steps: 'false',
      },
      headers: { 'User-Agent': USER_AGENT },
      timeout: REQUEST_TIMEOUT_MS,
    }
  );

  const route = response.data?.routes?.[0];
  const durationSeconds = Number(route?.duration);
  const distanceMeters = Number(route?.distance);
  if (!Number.isFinite(durationSeconds) || !Number.isFinite(distanceMeters)) {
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
  routeCache.set(cacheKey, result);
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
