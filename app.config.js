// Extiende app.json. En GitHub Pages la app vive en /<repo>/, así que el
// workflow pasa EXPO_BASE_URL=/<repo> al exportar la versión web.
module.exports = ({ config }) => ({
  ...config,
  experiments: {
    ...(config.experiments || {}),
    ...(process.env.EXPO_BASE_URL ? { baseUrl: process.env.EXPO_BASE_URL } : {}),
  },
});
