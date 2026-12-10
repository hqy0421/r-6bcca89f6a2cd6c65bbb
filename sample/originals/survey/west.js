globalThis.atlasWest = function westSurvey() {
  const reading = '西区 · 平整';
  globalThis.atlasObserve('west-check', new Error(reading).stack);
  return reading;
};
