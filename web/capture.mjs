function scriptLoad(url) {
  return new Promise((resolve, reject) => {
    const element = document.createElement('script');
    element.src = url;
    element.addEventListener('load', resolve, { once: true });
    element.addEventListener('error', () => reject(new Error('演练脚本加载失败')), { once: true });
    document.head.append(element);
  });
}

function timingRecord(name) {
  const entries = performance.getEntriesByName(name, 'resource');
  const entry = entries.at(-1);
  if (!entry) {
    throw new Error('浏览器没有返回本次加载的资源时序');
  }
  return {
    name: entry.name,
    initiatorType: entry.initiatorType,
    startTime: entry.startTime,
    responseEnd: entry.responseEnd,
    duration: entry.duration,
    transferSize: entry.transferSize,
    decodedBodySize: entry.decodedBodySize,
  };
}

export class Rehearsal {
  constructor(workspace) {
    this.workspace = workspace;
    this.preparation = null;
    this.active = false;
  }

  async prepare() {
    if (this.preparation) {
      return this.preparation;
    }
    this.preparation = this.load();
    try {
      return await this.preparation;
    } catch (error) {
      this.preparation = null;
      throw error;
    }
  }

  async load() {
    const response = await fetch(this.workspace.mapResource);
    if (!response.ok) {
      throw new Error('无法取得本次构建的映射');
    }
    const map = await response.json();
    if (map.version !== 3 || map.file !== this.workspace.map.file) {
      throw new Error('浏览器收到其他构建的映射');
    }
    await scriptLoad(this.workspace.resource);
    if (typeof window.mapAtlasRun !== 'function') {
      throw new Error('演练入口缺失');
    }
    return {
      script: timingRecord(this.workspace.resource),
      map: timingRecord(this.workspace.mapResource),
    };
  }

  async record() {
    if (this.active) {
      throw new Error('已有演练进行中');
    }
    this.active = true;
    const previous = window.atlasObserve;
    try {
      const timings = await this.prepare();
      const events = [];
      window.atlasObserve = (label, stack) => {
        events.push({
          label,
          stack,
          at: performance.now(),
        });
      };
      const started = performance.now();
      await window.mapAtlasRun();
      return {
        batch: {
          build: this.workspace.build,
          resource: timings.script,
          started,
          finished: performance.now(),
          events,
        },
        timings,
      };
    } finally {
      window.atlasObserve = previous;
      this.active = false;
    }
  }
}
