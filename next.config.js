module.exports = {
  typescript: { ignoreBuildErrors: true }, eslint: { ignoreDuringBuilds: true },
  async rewrites() {   // the old website files call api.php and open "/": keep them unchanged
    return { beforeFiles: [{ source: '/api.php', destination: '/api/att' }, { source: '/', destination: '/index.html' }] };
  },
};
