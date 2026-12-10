globalThis.atlasEast = function eastSurvey() {
  const reading = '东区 · 🌱';
  globalThis.atlasObserve('east-check', new Error(reading).stack);
  return reading;
};
