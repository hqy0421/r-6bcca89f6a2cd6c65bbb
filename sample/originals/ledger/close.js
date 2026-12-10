globalThis.atlasClose = function closeSurvey() {
  globalThis.atlasObserve('close-check', new Error('交接').stack);
  return true;
};
