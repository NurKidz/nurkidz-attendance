module.exports = {
  typescript: { ignoreBuildErrors: true }, eslint: { ignoreDuringBuilds: true },
  async rewrites() {   // the old website files call api.php and open "/": keep them unchanged
    return { beforeFiles: [{ source: '/api.php', destination: '/api/att' }, { source: '/portal.php', destination: '/portal' }, { source: '/index.php', destination: '/index.html' }, { source: '/', destination: '/index.html' }] };
  },
};
