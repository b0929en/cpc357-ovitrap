// Mock tropical weather for seeded and simulated traps.
// Air temperature and humidity are rounded to whole numbers, like a DHT11 reports them.
// Water temperature is rounded to 1/16 degree, like a DS18B20 at 12-bit resolution.

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand) {
  const u = Math.max(rand(), 1e-9);
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function dayRainValue(dayString) {
  let h = 2166136261;
  for (const ch of dayString) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return (h % 1000) / 1000;
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/**
 * One reading at time ts (Date). bias: per-trap offset in degrees C. prevWater: previous water temp.
 * Returns {air_c, rh, water_c}.
 */
function sample(ts, bias, prevWater, rand) {
  const myt = new Date(ts.getTime() + 8 * 3600e3);              // Malaysia time
  const hour = myt.getUTCHours() + myt.getUTCMinutes() / 60;
  const rainy = dayRainValue(myt.toISOString().slice(0, 10)) < 0.3;
  const mean = rainy ? 27.4 : 29.0;
  const amp = rainy ? 2.2 : 3.6;
  const airRaw = mean + amp * Math.sin((2 * Math.PI * (hour - 9)) / 24) + bias + gaussian(rand) * 0.4;
  const rhRaw = 100 - (airRaw - 23) * 4.2 + (rainy ? 7 : 0) + gaussian(rand) * 1.5;
  const water0 = prevWater == null ? airRaw - 1 : prevWater;
  const waterRaw = water0 + (airRaw - 1.0 - water0) * 0.08 + gaussian(rand) * 0.03;  // slow follower of air
  return {
    air_c: Math.round(airRaw),
    rh: Math.round(clamp(rhRaw, 50, 99)),
    water_c: Math.round(waterRaw * 16) / 16,
    waterRaw,
  };
}

function poisson(mean, rand) {
  const L = Math.exp(-mean);
  let k = 0;
  let p = 1;
  do { k += 1; p *= rand(); } while (p > L);
  return k - 1;
}

module.exports = { mulberry32, gaussian, sample, poisson };
