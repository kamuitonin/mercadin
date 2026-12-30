export default {
  worker: {
    name: 'mercadin',
    compatibilityDate: '2026-12-30',
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
    assets: {
      notFoundHandling: 'single-page-application',
    },
  },
};
